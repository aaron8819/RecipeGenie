import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { localMode, ownerReads, passwordLogin } from './local'
import { parseFilters } from './route-state'
import { formatMeasure } from '../../domain/quantities/quantity'
const a = 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa'
const b = 'bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb'
const calls: URL[] = []
function row(owner: string) {
  return {
    user_id: owner,
    recipe_uuid: owner,
    name: 'Supper',
    category: 'Dinner',
    total_time_minutes: null,
    servings: 4,
    tags: null,
    favorite: null,
    ingredient_sections: [
      {
        label: null,
        ingredients: [
          {
            item: 'Salt',
            amount: 0.5,
            unit: 'tsp',
            quantityV1: {
              version: 1,
              kind: 'exact',
              authored: '½',
              value: { numerator: '1', denominator: '2' },
            },
          },
        ],
      },
    ],
    instruction_sections: [{ label: null, steps: ['Stir'] }],
    notes: ['Private ' + owner],
  }
}
const request = vi.fn(async (input: string, init: RequestInit) => {
  const u = new URL(input)
  calls.push(u)
  expect(u.origin).toBe('http://127.0.0.1:54321')
  expect(init.cache).toBe('no-store')
  expect(init.redirect).toBe('error')
  if (u.pathname === '/auth/v1/token') {
    expect(init.method).toBe('POST')
    return Response.json({ access_token: 'test' })
  }
  expect(init.method ?? 'GET').toBe('GET')
  const token = new Headers(init.headers).get('Authorization')
  const owner = token === 'Bearer first' ? a : b
  if (u.pathname === '/auth/v1/user') return Response.json({ id: owner })
  expect(u.searchParams.get('user_id')).toBe('eq.' + owner)
  if (Number(u.searchParams.get('offset'))) return Response.json([])
  if (u.pathname === '/rest/v1/recipe_history')
    return Response.json([{ id: 1, user_id: owner, recipe_uuid: owner, date_made: '2026-01-01' }])
  const filter = u.searchParams.get('recipe_uuid')
  return Response.json(filter && filter !== 'eq.' + owner ? [] : [row(owner)])
})
beforeEach(() => {
  calls.length = 0
  vi.stubEnv('RG_V2_SOURCE', 'local')
  vi.stubEnv('RG_V2_LOCAL_KEY', 'sb_publishable_test')
  vi.stubGlobal('fetch', request)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  request.mockClear()
})
it('separates concurrent owners and filters a foreign detail', async () => {
  const [one, two] = await Promise.all([ownerReads('first'), ownerReads('second')])
  const f = parseFilters({ user_id: b })
  const [first, second] = await Promise.all([one!.listRecipes(f), two!.listRecipes(f)])
  expect(first.items[0]).toMatchObject({ id: a, timesMade: 1 })
  expect(first.items[0]).not.toHaveProperty('notes')
  expect(second.items[0].id).toBe(b)
  expect(await one!.getRecipe(b)).toBeNull()
  expect(await two!.getRecipe(a)).toBeNull()
  const detail = await one!.getRecipe(a)
  expect(detail?.notes).toEqual(['Private ' + a])
  expect(formatMeasure(detail!.ingredients[0].items[0].measure, 4, 3)).toBe('⅜ tsp')
  expect(await two!.getRecipe('bad')).toBeNull()
})
it('fails closed on a mismatched owner, malformed payload or unavailable read', async () => {
  const source = await ownerReads('first')
  for (const body of [[{ ...row(a), user_id: b }], [{ ...row(a), notes: 'bad' }], {}]) {
    request.mockResolvedValueOnce(Response.json(body))
    await expect(source!.getRecipe(a)).rejects.toThrow()
  }
  request.mockResolvedValueOnce(new Response(null, { status: 500 }))
  await expect(source!.listRecipes(parseFilters({}))).rejects.toThrow()
})
it('never reads after missing or expired identity', async () => {
  expect(await ownerReads(undefined)).toBeNull()
  request.mockResolvedValueOnce(new Response(null, { status: 401 }))
  expect(await ownerReads('expired')).toBeNull()
  expect(request).toHaveBeenCalledTimes(1)
})
it('rejects mixed configuration and secret keys', async () => {
  vi.stubEnv('RG_V2_SOURCE', undefined)
  expect(() => localMode()).toThrow()
  vi.stubEnv('RG_V2_SOURCE', 'local')
  vi.stubEnv('RG_V2_LOCAL_KEY', 'sb_secret_test')
  await expect(ownerReads('first')).rejects.toThrow()
  expect(calls).toHaveLength(0)
})
it('posts credentials only to local auth', async () => {
  expect(await passwordLogin('local@example.test', 'synthetic')).toMatchObject({ token: 'test' })
  expect(calls[0].pathname).toBe('/auth/v1/token')
})
it('preserves valid recipes and reports unsupported records without masking owner drift', async () => {
  const source = await ownerReads('first')
  request.mockResolvedValueOnce(Response.json([row(a), { ...row(a), recipe_uuid: b, servings: 0 }]))
  const list = await source!.listRecipes(parseFilters({}))
  expect(list.skipped).toBe(1)
  expect(list.items.map((r) => r.id)).toEqual([a])
  request.mockResolvedValueOnce(Response.json([row(a), row(b)]))
  await expect(source!.listRecipes(parseFilters({}))).rejects.toThrow('Unexpected cookbook row')
})
it('keeps a read-only session on the original schema even with a matching write allowlist', async () => {
  vi.stubEnv('RG_V2_SOURCE', 'local-readonly')
  vi.stubEnv('RG_V2_WRITE_OWNERS', a)
  request.mockResolvedValueOnce(Response.json({ id: a, email: 'willow-a@example.test' }))
  const source = (await ownerReads('first'))!
  expect(source.writable).toBe(false)
  request.mockResolvedValueOnce(
    Response.json([
      {
        user_id: a,
        week_date: '2026-12-13',
        recipe_uuids: [b],
        day_assignment_recipe_uuids: { [b]: 2 },
        made_recipe_uuids: [b],
      },
    ])
  )
  const plan = await source.planner.week('2026-12-13')
  expect(plan.entries).toEqual([{ id: b, day: 2, cooked: true }])
  await expect(source.planner.saveTemplate('Test', plan.entries)).rejects.toThrow('Read-only')
  await expect(source.shopping({ kind: 'complete' })).rejects.toThrow('Read-only')
  expect(request).toHaveBeenCalledTimes(2)
})
it('reads saved trip and pantry with owner-scoped GETs and refuses foreign inventory', async () => {
  const source = (await ownerReads('first'))!
  const document = {
    schemaVersion: 3,
    recipeEntries: {},
    manualItems: [
      { id: 'm', bucket: 'items', displayName: 'Lettuce', quantity: null, checked: true },
    ],
    itemOverrides: {},
    preferences: {},
  }
  request.mockResolvedValueOnce(Response.json([{ user_id: a, document }]))
  request.mockResolvedValueOnce(Response.json([{ id: 'p', item: 'Salt', user_id: a }]))
  request.mockResolvedValueOnce(Response.json([]))
  expect(await source.inventory()).toMatchObject({
    pantry: ['Salt'],
    items: [{ name: 'Lettuce', status: 'In cart' }],
    warning: '',
  })
  for (const [path, init] of request.mock.calls.slice(1)) {
    expect(new URL(path).searchParams.get('user_id')).toBe('eq.' + a)
    expect(init.method ?? 'GET').toBe('GET')
  }
  request
    .mockResolvedValueOnce(Response.json([{ user_id: b, document }]))
    .mockResolvedValueOnce(Response.json([]))
  await expect(source.inventory()).rejects.toThrow('Unexpected inventory')
  request
    .mockResolvedValueOnce(Response.json([{ user_id: a, document: { schemaVersion: 999 } }]))
    .mockResolvedValueOnce(Response.json([]))
  expect((await source.inventory()).warning).toContain('needs review')
})
it('keeps fetching short pages for recipes, history, titles, templates and Journal', async () => {
  const source = (await ownerReads('first'))!
  vi.stubGlobal('fetch', async (path: string) => {
    const url = new URL(path)
    const q = url.searchParams
    const offset = q.has('or')
      ? q.get('or')!.includes('id.lt.2')
        ? 1
        : 2
      : Number(q.get('offset'))
    if (offset >= 2) return Response.json([])
    const id = [a, b][offset]
    const data = {
      ...row(a),
      id: 2 - offset,
      recipe_uuid: id,
      date_made: '2026-12-13T12:00:00Z',
      recipe_uuids: [id],
      day_assignment_recipe_uuids: {},
    }
    return Response.json([data])
  })
  const list = await source.listRecipes(parseFilters({}))
  expect(list.items.map((r) => r.timesMade)).toEqual([1, 1])
  expect(await source.planner.templates()).toHaveLength(2)
  expect(Object.keys(await source.journal.titles([a, b]))).toEqual([a, b])
  expect(await source.journal.events('start', 'end')).toHaveLength(2)
})
it('rejects a repeated short page instead of counting it twice', async () => {
  const source = (await ownerReads('first'))!
  vi.stubGlobal('fetch', async () => Response.json([{ ...row(a), id: 1 }]))
  await expect(source.planner.templates()).rejects.toThrow('page identity')
})
