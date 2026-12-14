// Read-only diagnostics for a disposable kitchen. Never return private fields.
import { reconstructTrip } from '../shopping/saved-trip'
import { dateKey, dayOf } from '../../lib/planner-utils'
import { nextSlot, type Plan } from '../planner/plan'
import { findRecipe, uuid } from './collection'
import { mapRecipe, record } from './row'
import { scaleAll } from '../../domain/quantities/quantity'

const fields = {
  recipes: [
    'recipe_uuid',
    'recipe_uuid,name,category,tags,favorite,total_time_minutes,servings,yield_metadata,ingredient_sections,instruction_sections,notes',
  ],
  recipe_history: ['id', 'id,recipe_uuid,date_made'],
  weekly_plans: [
    'week_date',
    'week_date,recipe_uuids,day_assignment_recipe_uuids,made_recipe_uuids,scale',
  ],
  plan_templates: ['id', 'id,recipe_uuids,day_assignment_recipe_uuids'],
  pantry_items: ['id', 'id,item'],
  user_config: ['user_id', 'week_start_day'],
  shopping_list: ['user_id', 'document,content_revision,content_epoch,trip_id,trip_revision'],
} as const
type Table = keyof typeof fields
export const tables = Object.keys(fields) as Table[]
type Row = Record<string, unknown>
function validId(v: unknown): v is string {
  return typeof v === 'string' && uuid.test(v)
}
function object(v: unknown): v is Row {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
function shopping(row: Row | undefined, pantry: string[]) {
  if (!row) return 'missing'
  const d = row.document
  if (
    !object(d) ||
    typeof d.schemaVersion !== 'number' ||
    !Number.isSafeInteger(d.schemaVersion) ||
    !validId(row.trip_id) ||
    [row.content_revision, row.content_epoch, row.trip_revision].some(
      (n) => typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0
    )
  )
    return 'malformed'
  if (![1, 2, 3, 4].includes(d.schemaVersion)) return 'unsupported'
  if (
    !object(d.recipeEntries) ||
    !object(d.itemOverrides) ||
    !object(d.preferences) ||
    !Array.isArray(d.manualItems) ||
    (d.schemaVersion === 1 && !Array.isArray(d.order))
  )
    return 'malformed'
  try {
    reconstructTrip(d, undefined, pantry)
  } catch {
    return 'malformed'
  }
  // Inventory checks do not establish full compatibility. V1's authoritative reader still owns document validation.
  return 'v' + d.schemaVersion + '-needs-validation'
}
export function meals(row: Row, strict = false) {
  const ids = row.recipe_uuids
  const days = record(row.day_assignment_recipe_uuids)
  const made = row.made_recipe_uuids === undefined ? [] : row.made_recipe_uuids
  if (
    !Array.isArray(ids) ||
    !ids.every(validId) ||
    new Set(ids).size !== ids.length ||
    !Array.isArray(made) ||
    !made.every((id) => ids.includes(id)) ||
    new Set(made).size !== made.length ||
    // V1 can retain assignments after removal. Only membership creates a meal.
    Object.keys(days).some((id) => !validId(id) || (strict && !ids.includes(id)))
  )
    throw Error('Invalid membership')
  return ids.map((id) => {
    const day = days[id]
    if (
      day !== undefined &&
      (typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 6)
    )
      throw Error('Invalid day')
    return { id, day: day ?? null, cooked: made.includes(id) }
  })
}
// week_date anchors historical assignments even after a preference change.
export function accountWeek(row: Row) {
  if (typeof row.week_date !== 'string') throw Error('Invalid week')
  const start = dayOf(row.week_date)
  const scale = row.scale ?? 1
  if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0)
    throw Error('Invalid scale')
  const plan: Plan = {}
  const unassigned: Plan[string][] = []
  const entries = meals(row)
  for (const { id, day, cooked } of entries) {
    const dinner = { recipe: id, cooked }
    if (day === null) {
      unassigned.push(dinner)
      continue
    }
    const date = new Date(start)
    date.setDate(start.getDate() + day)
    plan[nextSlot(plan, dateKey(date))] = dinner
  }
  return { start, plan, unassigned, scale, entries }
}

export async function inspectKitchen(owner: string, get: (path: string) => Promise<unknown>) {
  if (!validId(owner)) throw Error('Invalid identity')
  // Intentionally unfiltered to exercise the disposable service's owner policies.
  async function read(table: Table) {
    const [key, columns] = fields[table]
    const rows: Row[] = []
    const seen = new Set<unknown>()
    for (;;) {
      const query = new URLSearchParams({
        select: 'user_id,' + columns,
        order: key + '.asc',
        offset: String(rows.length),
        limit: '200',
      })
      const page = await get('/rest/v1/' + table + '?' + query)
      if (!Array.isArray(page)) throw Error('Unexpected response')
      if (!page.length) return rows
      for (const value of page) {
        const row = record(value)
        if (row.user_id !== owner) throw Error('Foreign owner in ' + table)
        if (row[key] == null || seen.has(row[key]))
          throw Error('Missing or repeated identity in ' + table)
        seen.add(row[key])
        rows.push(row)
      }
    }
  }
  const recipes = await read('recipes')
  const ids = new Set(recipes.map((r) => r.recipe_uuid))
  let unreadable = 0,
    fixed = 0
  for (const row of recipes) {
    try {
      const r = mapRecipe(row, true)
      if (!findRecipe([r], r.id, true)) throw Error('Invalid recipe')
      try {
        scaleAll(
          r.ingredients.flatMap((g) => g.items.map((i) => i.measure)),
          r.yield,
          r.yield === 1 ? 2 : r.yield - 1
        )
      } catch {
        fixed++
      }
    } catch {
      unreadable++
    }
  }
  const history = await read('recipe_history')
  if (
    history.some(
      (r) =>
        !Number.isSafeInteger(r.id) ||
        typeof r.date_made !== 'string' ||
        !Number.isFinite(Date.parse(r.date_made)) ||
        (r.recipe_uuid !== null && !validId(r.recipe_uuid))
    )
  )
    throw Error('Invalid history')
  const plans = await read('weekly_plans')
  const templates = await read('plan_templates')
  const saved = plans.map(accountWeek)
  const weeks = saved.map((week) => week.entries)
  const planned = weeks.flat()
  const reused = templates.flatMap((row) => meals(row))
  const pantry = await read('pantry_items')
  if (pantry.some((r) => typeof r.item !== 'string' || !r.item.trim()))
    throw Error('Invalid pantry entry')
  const [config] = await read('user_config')
  const start = config?.week_start_day
  if (
    start != null &&
    (typeof start !== 'number' || !Number.isInteger(start) || start < 0 || start > 6)
  )
    throw Error('Invalid week start')
  return {
    recipes: recipes.length,
    unreadable,
    fixed,
    events: history.length,
    unlinked: history.filter((r) => !ids.has(r.recipe_uuid)).length,
    weeks: weeks.length,
    meals: planned.length,
    cooked: planned.filter((m) => m.cooked).length,
    unassigned: planned.filter((m) => m.day === null).length,
    multiMealWeeks: weeks.filter((w) => {
      const assigned = w.filter((m) => m.day !== null)
      return new Set(assigned.map((m) => m.day)).size < assigned.length
    }).length,
    scaledWeeks: saved.filter((p) => p.scale !== 1).length,
    differentWeekStarts: saved.filter((p) => start != null && p.start.getDay() !== start).length,
    templates: templates.length,
    missingReferences: [...planned, ...reused].filter((m) => !ids.has(m.id)).length,
    pantry: pantry.length,
    weekStart: start ?? null,
    shopping: shopping(
      (await read('shopping_list'))[0],
      pantry.map((r) => String(r.item))
    ),
  }
}
