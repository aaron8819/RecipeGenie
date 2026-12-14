import { afterEach, expect, it, vi } from 'vitest'
import { persist } from './persist'
import { draftFor } from './draft'

const owner = 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa'
const id = 'bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb'
const draft = { ...draftFor(), name: 'RG2 TEST bbbbbbbb Toast', ingredients: '1 apple', method: 'Slice.' }
const current = { name: draft.name, revision: 'current' }
vi.mock('next/headers', () => ({ cookies: () => { throw Error('No local cookie') } }))
vi.mock('./session', () => ({
  cookbook: async () => ({ owner, writable: false, getRecipe: async () => current }),
  recipeQualification: async (key: string, version: string) =>
    key === id && version === 'active'
      ? { origin: 'https://synthetic.invalid', publishableKey: 'public', token: 'synthetic' }
      : null,
}))

afterEach(() => vi.unstubAllGlobals())
it('writes only the marked test recipe with owner and revision filters', async () => {
  const send = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(async () =>
    Response.json([{ user_id: owner, recipe_uuid: id }]))
  vi.stubGlobal('fetch', send)
  const favorite = { kind: 'favorite', revision: 'current', favorite: true } as const
  await persist(owner, id, favorite, 'stale')
  await persist(owner, owner, favorite, 'active')
  await persist(id, id, favorite, 'active')
  await persist(owner, id, { ...favorite, revision: 'old' }, 'active')
  await persist(owner, id, { kind: 'made', day: '2026-12-13' }, 'active')
  await persist(owner, id, { kind: 'create', draft: { ...draft, name: 'Toast' } }, 'active')
  expect(send).not.toHaveBeenCalled()
  expect(await persist(owner, id, { kind: 'create', draft }, 'active')).toBe('')
  const [url, create] = send.mock.calls[0]
  expect(new URL(url).origin).toBe('https://synthetic.invalid')
  expect(create.method).toBe('POST')
  expect(JSON.parse(String(create.body))).toMatchObject({ id, recipe_uuid: id, user_id: owner })
  expect(await persist(owner, id, favorite, 'active')).toBe('')
  const [path, patch] = send.mock.calls[1]
  expect(patch.method).toBe('PATCH')
  expect(Object.fromEntries(new URL(path).searchParams)).toMatchObject({
    user_id: 'eq.' + owner, recipe_uuid: 'eq.' + id, updated_at: 'eq.current',
  })
  expect(JSON.parse(String(patch.body))).toEqual({ favorite: true })
})
