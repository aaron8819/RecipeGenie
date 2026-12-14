import { readPages } from '../../lib/read-pages'
import { readInventory } from '../shopping/inventory'
import { journalReads } from '../journal/reads'
import { mapRecipe, record } from './row'
import { validateSummary, filterRecipes, findRecipe, uuid } from './collection'
import type { Filters } from './route-state'

export function accountReads(owner: string, get: (path: string) => Promise<Response>) {
  async function rows(
    table: 'recipes' | 'recipe_history',
    select: string,
    order: string,
    id?: string
  ) {
    const query = new URLSearchParams({
      select: 'user_id,recipe_uuid,' + select,
      user_id: 'eq.' + owner,
      order,
      limit: '200',
    })
    if (id) query.set('recipe_uuid', 'eq.' + id)
    return readPages(
      async (offset) => {
        query.set('offset', String(offset))
        const res = await get('/rest/v1/' + table + '?' + query)
        if (!res.ok) throw Error('Cookbook unavailable')
        const data: unknown = await res.json()
        if (!Array.isArray(data)) throw Error('Unexpected response')
        return data.map((raw) => {
          const row = record(raw)
          if (row.user_id !== owner || (id && row.recipe_uuid !== id))
            throw Error('Unexpected cookbook row')
          return row
        })
      },
      (row) => (table === 'recipes' ? row.recipe_uuid : row.id),
      id ? 1 : Infinity
    )
  }
  const fields =
    'name,category,tags,favorite,servings,yield_metadata,total_time_minutes,updated_at,ingredient_sections'

  return {
    owner,
    inventory: () => readInventory(owner, get),
    journal: journalReads(owner, get),
    async listRecipes(f: Filters) {
      const [data, history] = await Promise.all([
        rows('recipes', fields, 'created_at.desc.nullslast,recipe_uuid.asc'),
        rows('recipe_history', 'id,date_made', 'id.asc'),
      ])
      let skipped = 0
      const recipes = data.flatMap((row) => {
        try {
          const recipe = mapRecipe(row, false)
          validateSummary(recipe)
          return [recipe]
        } catch {
          skipped++
          return []
        }
      })
      const index = new Map(recipes.map((r) => [r.id, r]))
      for (const event of history) {
        if (event.recipe_uuid === null) continue
        if (typeof event.recipe_uuid !== 'string' || typeof event.date_made !== 'string')
          throw Error('Invalid history')
        const r = index.get(event.recipe_uuid)
        if (!r) continue
        r.timesMade++
        if (!r.lastMade || r.lastMade < event.date_made) r.lastMade = event.date_made
      }
      return { ...filterRecipes(recipes, f), skipped }
    },
    async getRecipe(id: string) {
      if (!uuid.test(id)) return null
      const data = await rows(
        'recipes',
        fields + ',notes,instruction_sections',
        'recipe_uuid.asc',
        id.toLowerCase()
      )
      if (data.length > 1) throw Error('Ambiguous recipe')
      return findRecipe(
        data.map((row) => mapRecipe(row, true)),
        id, true
      )
    },
  }
}
