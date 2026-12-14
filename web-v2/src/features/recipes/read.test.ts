import { expect, it, vi, afterEach } from 'vitest'
import { recipes } from '../../fixtures/recipes'
import { getRecipe, listRecipes } from './read'
import { parseFilters, listUrl } from './route-state'
const defaults = parseFilters({})
afterEach(() => vi.restoreAllMocks())
it('keeps article data off summaries and preserves authored order', () => {
  const rows = listRecipes(defaults).items
  expect(rows).toHaveLength(10)
  for (const row of rows) {
    expect(row).not.toHaveProperty('ingredients')
    expect(row).not.toHaveProperty('notes')
    expect(getRecipe(row.id)).toMatchObject(row)
  }
  const r = getRecipe(recipes[3].id)!
  expect(r.ingredients.map((g) => g.label)).toEqual(['Sheet pan', 'Lemon dressing'])
  expect(r.method.map((g) => g.label)).toEqual(['Roast the salmon', 'Finish'])
  expect(r.notes).toEqual([
    'Save a little lemon zest for the table.',
    'Add thin asparagus halfway through roasting.',
  ])
})
it('uses identity even with duplicate titles', () => {
  vi.spyOn(recipes, 'find').mockReturnValueOnce({ ...recipes[1], name: recipes[0].name })
  expect(getRecipe(recipes[1].id)?.id).toBe(recipes[1].id)
  expect(getRecipe('bad')).toBeNull()
  expect(getRecipe('ffffffff-ffff-4fff-8fff-ffffffffffff')).toBeNull()
})
it('surfaces malformed details and failed reads', () => {
  vi.spyOn(recipes, 'find')
    .mockReturnValueOnce({ ...recipes[0], method: [] })
    .mockImplementationOnce(() => {
      throw Error('offline')
    })
  expect(() => getRecipe(recipes[0].id)).toThrow('Incomplete')
  expect(() => getRecipe(recipes[0].id)).toThrow('offline')
})
it('preserves combined URL filters and ignores untrusted destinations', () => {
  const f = parseFilters({
    q: ' lemon ',
    tags: ['Quick', 'Quick', 'One pan'],
    favorite: 'true',
    view: 'list',
    sort: 'name',
    from: '//example.org',
  })
  expect(listUrl(f)).toBe(
    '/recipes?q=lemon&tags=Quick&tags=One+pan&favorite=true&sort=name&view=list'
  )
  expect(listRecipes(f).items.map((r) => r.name)).toEqual(['Lemon Herb Salmon'])
})
