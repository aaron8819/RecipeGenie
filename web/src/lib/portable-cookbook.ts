import type { Database, Json } from "@/types/database"
import { readImportSource } from "./recipe-import-source"
import { normalizeRecipeShareSnapshot } from "./recipe-data-validation"
import { validateRecipeStructure } from "./recipe-structure"
import { isRecipeUuid } from "./recipe-identity"
import { canonicalShoppingPayload as canonical } from "./shopping-command"
import { readShoppingCompatibility } from "./shopping-compatibility"

type Tables = Database["public"]["Tables"]
type Owned<T extends keyof Tables> = Omit<Tables[T]["Row"], "user_id">
export interface Cookbook {
  version: 1
  owner: string
  recipes: Omit<Owned<"recipes">, "id">[]
  history: (Pick<Owned<"recipe_history">, "recipe_uuid" | "date_made" | "feedback"> & { operation_id: string })[]
  pantry: Owned<"pantry_items">[]
  weeks: Omit<Owned<"weekly_plans">, "recipe_ids" | "day_assignments" | "made_recipe_ids">[]
  templates: Omit<Owned<"plan_templates">, "recipe_ids" | "day_assignments">[]
  settings: Owned<"user_config"> | null
  shopping: Json
  preferences: string | null
}

const uuid = (value: unknown) => typeof value === "string" && isRecipeUuid(value)
const strings = (value: unknown) => Array.isArray(value) && value.every(v => typeof v === "string")
const date = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value))
const nullableDate = (value: unknown) => value === null || date(value)
const days = (value: unknown) => value === null || (Array.isArray(value) &&
  value.every(n => Number.isInteger(n) && n >= 0 && n <= 6))
const counts = (value: unknown) => value === null || (typeof value === "object" &&
  !Array.isArray(value) && Object.values(value).every(n => Number.isSafeInteger(n) && n >= 0))
function requireValid(condition: unknown, area: string): asserts condition {
  if (!condition) throw new Error("Invalid cookbook " + area + ". Nothing was imported.")
}

function planValid(available: Set<string>, plan: Cookbook["weeks"][number] | Cookbook["templates"][number]) {
  const ids = plan.recipe_uuids
  const assignments = plan.day_assignment_recipe_uuids
  return Array.isArray(ids) && ids.every(uuid) && new Set(ids).size === ids.length &&
    assignments && typeof assignments === "object" && !Array.isArray(assignments) &&
    Object.entries(assignments).every(([id, day]) => uuid(id) && available.has(id) &&
      typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6)
}

// Preserve raw authored fields. Validation must never "repair" the archive.
export function readCookbook(value: unknown, owner: string): Cookbook {
  const book = value as Cookbook
  requireValid(book?.version === 1 && uuid(owner) && book.owner === owner, "version or account")
  for (const group of ["recipes", "history", "pantry", "weeks", "templates"] as const) {
    requireValid(Array.isArray(book[group]) && book[group].every(row => row && typeof row === "object"), group)
  }
  for (const r of book.recipes) {
    requireValid(["prep_time_minutes", "cook_time_minutes", "total_time_minutes", "yield_metadata"].every(k => Object.hasOwn(r, k)) &&
      (r.import_source === null || readImportSource(r.import_source)) &&
      uuid(r.recipe_uuid) && nullableDate(r.created_at) && nullableDate(r.updated_at) &&
      (r.favorite === null || typeof r.favorite === "boolean") && strings(r.notes) &&
      (r.tags === null || strings(r.tags)) && (r.image_url === null || (typeof r.image_url === "string" &&
        !/^(?!https?:)[a-z]+:/i.test(r.image_url) && !r.image_url.includes(".."))) &&
      validateRecipeStructure({ ingredientSections: r.ingredient_sections, instructionSections: r.instruction_sections }).valid &&
      normalizeRecipeShareSnapshot({ ...r, tags: r.tags ?? [] }, "persist"), "recipe")
  }
  for (const h of book.history) {
    requireValid(typeof h.operation_id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(h.operation_id) &&
      (h.recipe_uuid === null || uuid(h.recipe_uuid)) && date(h.date_made) &&
      (h.feedback === null || (typeof h.feedback === "string" && h.feedback.length <= 2000)), "journal")
  }
  for (const p of book.pantry) requireValid(uuid(p.id) && typeof p.item === "string" && p.item.trim() &&
    nullableDate(p.created_at), "pantry")
  const s = book.settings
  requireValid(s === null || (s && (s.categories === null || strings(s.categories)) &&
    (s.enabled_planner_categories === null || strings(s.enabled_planner_categories)) &&
    days(s.excluded_days) && days(s.preferred_days) && counts(s.default_selection) &&
    (s.auto_assign_days === null || typeof s.auto_assign_days === "boolean") &&
    nullableDate(s.onboarding_completed_at) && (s.week_start_day === null || days([s.week_start_day])) &&
    (s.history_exclusion_days === null || Number.isSafeInteger(s.history_exclusion_days))), "settings")
  requireValid(book.preferences === null || typeof book.preferences === "string", "preferences")
  requireValid(book.shopping === null || readShoppingCompatibility(book.shopping, 0).status === "Supported", "shopping list")
  return book
}

export function previewCookbook(book: Cookbook, live: Cookbook, undone = new Set<string>()) {
  requireValid(book.owner === live.owner, "account")
  const conflicts: string[] = []
  let unchanged = 0
  function missing<T>(label: string, rows: T[], existing: T[], key: (row: T) => string,
    describe: (row: T) => string, blocked?: (row: T) => boolean) {
    const current = new Map(existing.map(row => [key(row), row]))
    const seen = new Set<string>()
    return rows.filter(row => {
      const id = key(row)
      requireValid(!seen.has(id), "duplicate " + label)
      seen.add(id)
      const saved = current.get(id)
      if (saved && canonical(row) === canonical(saved)) unchanged++
      else if (saved || blocked?.(row)) conflicts.push(label + " · " + describe(row))
      else return true
      return false
    })
  }
  const recipes = missing("Recipe", book.recipes, live.recipes, r => r.recipe_uuid, r => r.name)
  const available = new Set([...live.recipes, ...recipes].map(r => r.recipe_uuid))
  const unavailable = (plan: { recipe_uuids: string[] }) => plan.recipe_uuids.some(id => !available.has(id))
  const history = missing("Journal", book.history, live.history, h => h.operation_id, h => h.date_made,
    h => undone.has(h.operation_id) || !h.recipe_uuid || !available.has(h.recipe_uuid))
  const items = new Set(live.pantry.map(p => p.item.toLowerCase()))
  const pantry = missing("Pantry", book.pantry, live.pantry, p => p.id, p => p.item, p => {
    const name = p.item.toLowerCase()
    if (items.has(name)) return true
    items.add(name)
    return false
  })
  // Historical snapshots remain intact even when today's Planner cannot restore them.
  const invalidWeek = (w: Cookbook["weeks"][number]) => !(date(w.week_date) && /^\d{4}-\d\d-\d\d$/.test(w.week_date) &&
    nullableDate(w.generated_at) && planValid(available, w) && Array.isArray(w.made_recipe_uuids) &&
    w.made_recipe_uuids.every(id => w.recipe_uuids.includes(id)) &&
    (w.scale === null || (Number.isFinite(w.scale) && w.scale > 0))) || unavailable(w)
  const invalidTemplate = (t: Cookbook["templates"][number]) => !(uuid(t.id) && typeof t.name === "string" && t.name.trim() &&
    nullableDate(t.created_at) && nullableDate(t.updated_at) && counts(t.category_selection) && planValid(available, t)) || unavailable(t)
  const weeks = missing("Week", book.weeks, live.weeks, w => w.week_date, w => w.week_date, invalidWeek)
  const templates = missing("Template", book.templates, live.templates, t => t.id, t => t.name, invalidTemplate)
  function singleton<T>(label: string, archived: T | null, current: T | null) {
    if (archived !== null && current !== null) {
      if (canonical(archived) === canonical(current)) unchanged++
      else conflicts.push(label)
    }
    return current === null ? archived : null
  }
  const settings = singleton("Planner settings", book.settings, live.settings)
  const preferences = singleton("Device preferences", book.preferences, live.preferences)
  const shopping = singleton("Shopping trip", book.shopping, live.shopping)
  const rows = { owner: book.owner, version: 1, recipes, history, pantry, weeks, templates, settings }
  const count = recipes.length + history.length + pantry.length + weeks.length + templates.length + Number(!!settings)
  return { rows, count, conflicts, unchanged, preferences, shopping }
}
