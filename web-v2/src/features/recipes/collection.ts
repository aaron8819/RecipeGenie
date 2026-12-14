import { scaleAll } from '../../domain/quantities/quantity'
import type { Recipe, Summary } from './model'
import type { Filters } from './route-state'
export const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
export function validateSummary(r: Recipe): Summary {
  const { id, name, category, tags, minutes, favorite, kind, photo, lastMade, timesMade } = r
  if (
    !uuid.test(id) ||
    !name.trim() ||
    !category.trim() ||
    !Array.isArray(tags) ||
    !Number.isInteger(r.yield) ||
    r.yield < 1 ||
    r.yield > 100
  )
    throw Error('Invalid recipe summary')
  return {
    id,
    name,
    category,
    tags,
    minutes,
    favorite,
    kind,
    photo,
    lastMade,
    timesMade,
    yield: r.yield,
  }
}
export function findRecipe(recipes: Recipe[], id: string, allowMissingMethod = false) {
  if (!uuid.test(id)) return null
  const r = recipes.find((row) => row.id === id.toLowerCase())
  if (!r) return null
  validateSummary(r)
  if (
    !r.revision ||
    !r.ingredients.length ||
    (!allowMissingMethod && !r.method.length) ||
    r.method.some((g) => !g.steps.length || g.steps.some((step) => !step.trim())) ||
    r.ingredients.some((g) => !g.items.length || g.items.some((i) => !i.name.trim()))
  )
    throw Error('Incomplete recipe')
  scaleAll(
    r.ingredients.flatMap((g) => g.items.map((i) => i.measure)),
    r.yield,
    r.yield
  )
  return r
}
export function filterRecipes(recipes: Recipe[], f: Filters) {
  const rows = recipes.map(validateSummary)
  const items = rows.filter(
    (r, i) =>
      (!f.favorite || r.favorite) &&
      (!f.category || f.category === r.category) &&
      f.tags.every((t) => r.tags.includes(t)) &&
      (!f.q ||
        [
          r.name,
          r.category,
          ...r.tags,
          ...recipes[i].ingredients.flatMap((g) => g.items.map((i) => i.name)),
        ].some((v) => v.toLowerCase().includes(f.q.toLowerCase())))
  )
  // Rows are stored newest first.
  if (f.sort === 'name') items.sort((a, b) => a.name.localeCompare(b.name))
  if (f.sort === 'lastMade')
    items.sort((a, b) => (b.lastMade || '').localeCompare(a.lastMade || ''))
  if (f.sort === 'timesMade') items.sort((a, b) => b.timesMade - a.timesMade)
  return {
    items,
    categories: [...new Set(rows.map((r) => r.category))].sort(),
    tags: [...new Set(rows.flatMap((r) => r.tags))].sort(),
  }
}
