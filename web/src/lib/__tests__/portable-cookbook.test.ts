import { expect, it } from "vitest"
import { readCookbook, previewCookbook, type Cookbook } from "../portable-cookbook"
import { parseIngredientLine } from "../recipe-parser"
import { parseYieldMetadata } from "../recipe-quantity"
import { createEmptyShoppingDocument } from "../shopping-document"
import { planShoppingCommand, type ShoppingCommandContext } from "../shopping-command-planner"
import { readShoppingCommand } from "../shopping-command"

const owner = "10000000-0000-4000-8000-000000000001"
const id = "20000000-0000-4000-8000-000000000002"
const stamp = "2026-03-01T10:00:00Z"
it("preserves historical plans and isolates incompatible records at preview", () => {
  const book = fixture()
  Object.assign(book.weeks[0], { made_recipe_uuids: [owner] })
  Object.assign(book.templates[0], { day_assignment_recipe_uuids: null })
  const source = readCookbook(JSON.parse(JSON.stringify(book)), owner)
  expect(source).toEqual(book)
  const result = previewCookbook(source, { ...fixture(), weeks: [], templates: [] })
  expect(result.rows.weeks).toEqual([])
  expect(result.conflicts).toContain("Week · 2026-03-01")
})

it("restores leftover assignments only for owned recipes, without changing the active list", () => {
  const book = fixture()
  const live = fixture()
  live.weeks = []
  live.templates = []
  for (const plan of [...book.weeks, ...book.templates]) {
    plan.day_assignment_recipe_uuids = { [id]: 2, [owner]: 4 }
  }
  const source = readCookbook(JSON.parse(JSON.stringify(book)), owner)
  expect(previewCookbook(source, live).conflicts).toHaveLength(2)
  live.recipes.push({ ...live.recipes[0], recipe_uuid: owner })
  const restored = previewCookbook(source, live)
  expect(restored.rows.weeks).toEqual(book.weeks)
  expect(restored.rows.templates).toEqual(book.templates)
})

it("leaves undone meals out of the import transaction", () => {
  const book = fixture()
  const result = previewCookbook(book, { ...book, history: [], weeks: [] }, new Set([id]))
  expect(result.conflicts).toEqual(["Journal · " + stamp])
  expect(result.rows.history).toEqual([])
  expect(result.rows.weeks).toEqual(book.weeks)
})

function fixture() {
  const plan = { recipe_uuids: [id], day_assignment_recipe_uuids: { [id]: 2 } }
  const recipe = {
    recipe_uuid: id, created_at: stamp, updated_at: stamp, name: "Sauce", category: "Dinner",
    servings: 2, tags: ["quick"], prep_time_minutes: 2, cook_time_minutes: 15, total_time_minutes: 17,
    import_source: { capturedAt: stamp, format: "url", url: "https://example.com/sauce", extracted: { name: "Sauce" } },
    notes: ["Add lime."], favorite: true, image_url: owner + "/sauce.webp",
    ingredient_sections: [
      { label: "Sauce", ingredients: [parseIngredientLine("1 (14 oz) can tomatoes")] },
      { label: "Sauce", ingredients: [{ ...parseIngredientLine("1/3 cup stock"), alternatives: ["water"] }] },
    ],
    instruction_sections: [{ label: "Sauce", steps: ["Mix.", "Simmer."] }],
    yield_metadata: parseYieldMetadata("2 portions", 2),
  }
  return readCookbook(JSON.parse(JSON.stringify({
    version: 1, owner, recipes: [recipe], preferences: "Bold flavor",
    history: [{ operation_id: id, recipe_uuid: id, date_made: stamp, feedback: "Good." }],
    pantry: [{ id, item: "salt", created_at: stamp }],
    weeks: [{ ...plan, week_date: "2026-03-01", generated_at: stamp, made_recipe_uuids: [id], scale: 1 }],
    templates: [{ ...plan, name: "Dinner", id, created_at: stamp, updated_at: stamp, category_selection: {} }],
    shopping: createEmptyShoppingDocument(),
    settings: { auto_assign_days: false, categories: ["Dinner"], default_selection: { Dinner: 1 },
      enabled_planner_categories: null, excluded_days: [], history_exclusion_days: 7,
      onboarding_completed_at: stamp, preferred_days: [2], week_start_day: 1 },
  })), owner)
}

it("round trips all declared records, including package, authored text, yield and journal evidence", () => {
  const book = fixture()
  const empty: Cookbook = { owner, version: 1, recipes: [], history: [], pantry: [], weeks: [],
    templates: [], settings: null, shopping: null, preferences: null }
  const result = previewCookbook(book, empty)
  expect(result.count).toBe(6)
  const restored = readCookbook({ ...result.rows, shopping: result.shopping, preferences: result.preferences }, owner)
  expect(restored).toEqual(book)
  expect(restored.recipes[0].ingredient_sections).toMatchObject([
    { ingredients: [{ packageV1: expect.any(Object), originalText: expect.any(String) }] },
    { ingredients: [{ quantityV1: { value: { denominator: "3" } } }] },
  ])
  expect(previewCookbook(book, restored)).toMatchObject({ count: 0, unchanged: 8, conflicts: [] })
})

it("keeps divergent data, refuses duplicate IDs and rejects a foreign or malformed file", () => {
  const book = fixture()
  const live = fixture()
  live.recipes[0].notes = ["newer"]
  live.history[0].feedback = "different"
  live.preferences = "changed"
  expect(previewCookbook(book, live)).toMatchObject({ count: 0, conflicts: [
    "Recipe · Sauce", "Journal · " + stamp, "Device preferences",
  ] })
  expect(() => readCookbook(book, id)).toThrow(/account/)
  expect(() => readCookbook({ ...book, version: 2 }, owner)).toThrow()
  expect(() => readCookbook({ ...book, shopping: {} }, owner)).toThrow()
  book.recipes.push(book.recipes[0])
  expect(() => previewCookbook(book, live)).toThrow(/duplicate/)
  book.recipes[0].ingredient_sections = [{ label: null, ingredients: [{ item: "tomato", quantityV1: {} }] }]
  expect(() => readCookbook(book, owner)).toThrow(/recipe/)
})

it("admits a missing Shopping trip only, preserving acquired manual items", () => {
  const document = createEmptyShoppingDocument()
  document.manualItems.push({ id, displayName: "Salt", quantity: null, categoryKey: "pantry", bucket: "items", checked: true })
  const context: ShoppingCommandContext = { status: "Pending", row: null, dependencyRevision: "1",
    pantry: [], recipes: [], inverse: null, inverseRevision: null }
  const command = readShoppingCommand({ protocol: 1, observedRevision: 0, mutation: { type: "importTrip", document } })!
  expect(planShoppingCommand(context, command)).toMatchObject({ outcome: "Applied", document })
  expect(planShoppingCommand({ ...context, row: { document, content_revision: 1 } }, command).outcome).toBe("Conflict")
  expect(planShoppingCommand(context, { ...command, mutation: { type: "importTrip", document: {} } }).outcome).toBe("InvalidInput")
})
