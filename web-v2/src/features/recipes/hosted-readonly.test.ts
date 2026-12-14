import { afterEach, expect, it, vi } from 'vitest'
import { hostedReadOnly, validateRead, verifiedLogin } from './hosted-readonly'
import { parseFilters } from './route-state'
import { localMode } from './local'
vi.mock('server-only', () => ({}))
const owner = 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa'
const other = 'bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb'
const projectRef = 'abcdefghijklmnopqrst'
const origin = 'https://' + projectRef + '.supabase.co'
const target = {
  projectRef,
  owner,
  origin,
  publishableKey: 'sb_publishable_synthetic_example_only',
}
function token(extra: object = {}) {
  const claims = {
    iss: origin + '/auth/v1',
    sub: owner,
    role: 'authenticated',
    aud: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 60,
    ...extra,
  }
  return 'fake.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture'
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})
it('reads all seven table families through a verified owner with no command surface', async () => {
  vi.stubEnv('RG_V2_WRITE_OWNERS', owner)
  const jwt = token()
  const paths: string[] = []
  const send: typeof fetch = async (url, init) => {
    expect(init).toMatchObject({
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      headers: { apikey: target.publishableKey, Authorization: 'Bearer ' + jwt },
    })
    expect(init?.body).toBeUndefined()
    const u = new URL(String(url))
    expect(u.origin).toBe(origin)
    paths.push(u.pathname)
    if (paths.length === 1) return Response.json({ id: owner })
    expect(u.searchParams.getAll('user_id')).toEqual(['eq.' + owner])
    expect(u.searchParams.has('planned_week')).toBe(false)
    return Response.json([])
  }
  const source = await hostedReadOnly(target, jwt, send)
  expect(source.writable).toBe(false)
  expect(source).not.toHaveProperty('shopping')
  expect(Object.keys(source.planner).sort()).toEqual(['templates', 'week'])
  await source.listRecipes(parseFilters({}))
  await source.journal.weekStart()
  await source.journal.events('2026-11-01', '2026-12-13')
  await source.planner.week('2026-12-13')
  await source.planner.templates()
  await source.inventory()
  expect(paths[0]).toBe('/auth/v1/user')
  expect(new Set(paths.slice(1))).toEqual(
    new Set(
      [
        'recipes',
        'recipe_history',
        'weekly_plans',
        'plan_templates',
        'shopping_list',
        'pantry_items',
        'user_config',
      ].map((t) => '/rest/v1/' + t)
    )
  )
})
it('keeps hosted access unreachable from the existing runtime switch', () => {
  vi.stubEnv('RG_V2_SOURCE', 'hosted-readonly')
  expect(localMode).toThrow()
})
it('rejects unsafe targets and credentials before transport', async () => {
  const send = vi.fn()
  for (const bad of [
    { origin: origin + '/path' },
    { origin: 'http://' + projectRef + '.supabase.co' },
    { origin: origin + '.invalid' },
    { projectRef: 'other' },
    { publishableKey: 'sb_secret_example' },
    { owner: '' },
  ]) {
    await expect(hostedReadOnly({ ...target, ...bad }, token(), send)).rejects.toThrow()
  }
  for (const jwt of [
    'invalid',
    token({ sub: other }),
    token({ role: 'service_role' }),
    token({ iss: 'other' }),
    token({ exp: 0 }),
    token({ is_anonymous: true }),
    token({ aud: 'anon' }),
  ]) {
    await expect(hostedReadOnly(target, jwt, send)).rejects.toThrow()
  }
  expect(send).not.toHaveBeenCalled()
})
it('denies foreign or unconfirmed identities without reading tables', async () => {
  for (const response of [
    Response.json({ id: other }),
    Response.json({ id: owner, is_anonymous: true }),
    new Response(null, { status: 401 }),
    new Response(null, { status: 302 }),
  ]) {
    const send = vi.fn().mockResolvedValue(response)
    await expect(hostedReadOnly(target, token(), send)).rejects.toThrow()
    expect(send).toHaveBeenCalledTimes(1)
  }
})
it('rejects foreign rows even after a successful identity check', async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: owner }))
    .mockResolvedValueOnce(Response.json([{ user_id: other, recipe_uuid: owner }]))
  const source = await hostedReadOnly(target, token(), send)
  await expect(source.getRecipe(owner)).rejects.toThrow('Unexpected cookbook row')
})
it('stops before the next read after expiry', async () => {
  vi.useFakeTimers()
  const send = vi.fn().mockResolvedValueOnce(Response.json({ id: owner }))
  const source = await hostedReadOnly(target, token(), send)
  vi.advanceTimersByTime(61000)
  await expect(source.planner.templates()).rejects.toThrow('expired')
  expect(send).toHaveBeenCalledTimes(1)
})
it('refuses paths outside the scoped table reads', () => {
  const query = '?select=user_id&user_id=eq.' + owner
  for (const path of [
    '/v2/shopping',
    '/rest/v1/rpc/test' + query,
    '/rest/v1/recipes?select=user_id',
    '/rest/v1/recipes' + query + '&user_id=eq.' + other,
    '/rest/v1/recipes' + query + '#fragment',
    '/rest/v1/recipes' + query.replace(owner, other),
    'https://example.invalid/' + query,
  ]) {
    expect(() => validateRead(path, owner)).toThrow()
  }
})
it('checks the destination before handing a password to the transport', async () => {
  const send = vi.fn()
  await expect(
    verifiedLogin(
      { ...target, origin: origin + '.invalid' },
      'owner@example.test',
      'test-only',
      send
    )
  ).rejects.toThrow()
  expect(send).not.toHaveBeenCalled()
})
it('rejects malformed sessions before requesting an identity', async () => {
  for (const payload of [
    { access_token: token() },
    { access_token: token(), expires_in: -1 },
    { access_token: 'invalid', expires_in: 30 },
    { access_token: token({ sub: other }), expires_in: 30 },
  ]) {
    const send = vi.fn().mockResolvedValueOnce(Response.json(payload))
    expect(await verifiedLogin(target, 'owner@example.test', 'test-only', send)).toBeNull()
    expect(send).toHaveBeenCalledTimes(1)
  }
})
it('limits the session to the shorter of the provider lifetime and verified token expiry', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
  for (const seconds of [20, 600]) {
    const jwt = token()
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ access_token: jwt, expires_in: seconds }))
      .mockResolvedValueOnce(Response.json({ id: owner }))
    expect(await verifiedLogin(target, 'owner@example.test', 'test-only', send)).toEqual({
      token: jwt,
      seconds: Math.min(seconds, 60),
    })
    expect(send).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenNthCalledWith(
      1,
      origin + '/auth/v1/token?grant_type=password',
      expect.objectContaining({
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      })
    )
    expect(send).toHaveBeenNthCalledWith(
      2,
      origin + '/auth/v1/user',
      expect.objectContaining({ method: 'GET' })
    )
  }
})
