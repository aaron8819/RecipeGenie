import { afterEach, expect, it, vi } from 'vitest'
import { hostedReadOnly, logout, validateRead, verifiedLogin, verifyCode } from './hosted-readonly'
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
    session_id: 'eeeeeeee-eeee-4000-8000-eeeeeeeeeeee',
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
      ].map((t) => '/rest/v1/' + t),
    ),
  )
})
it('never routes hosted credentials to the local gateway', () => {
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
      send,
    ),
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
      }),
    )
    expect(send).toHaveBeenNthCalledWith(
      2,
      origin + '/auth/v1/user',
      expect.objectContaining({ method: 'GET' }),
    )
  }
})

const email = 'owner@example.test'
const approved = { ...target, ownerEmail: email }
const factor = 'cccccccc-cccc-4000-8000-cccccccccccc'
const identity = {
  id: owner,
  email,
  email_confirmed_at: new Date().toISOString(),
  factors: [{ id: factor, status: 'verified', factor_type: 'totp' }],
}
it('requires a confirmed email and the pinned owner before MFA', async () => {
  const send = vi.fn()
  expect(await verifiedLogin(approved, 'other@example.test', 'test-only', send)).toBeNull()
  expect(send).not.toHaveBeenCalled()
  for (const invalid of [
    { email_confirmed_at: null },
    { email: 'other@example.test' },
    { id: other },
    { factors: [{ status: 'verified', factor_type: 'phone' }] },
  ]) {
    send.mockResolvedValueOnce(Response.json({ ...identity, ...invalid }))
    await expect(hostedReadOnly(approved, token(), send)).rejects.toThrow()
  }
})
it('requires AAL2 for every read when an authenticator is enrolled', async () => {
  const jwt = token({ aal: 'aal1' })
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: jwt, expires_in: 60 }))
    .mockResolvedValueOnce(Response.json(identity))
    .mockResolvedValueOnce(Response.json(identity))
  const pending = await verifiedLogin(approved, email, 'test-only', send)
  expect(pending?.factor).toBe(factor)
  await expect(hostedReadOnly(approved, jwt, send)).rejects.toThrow('Second factor')
  expect(send).toHaveBeenCalledTimes(3)
})
it('challenges the saved factor and re-verifies the upgraded session', async () => {
  const jwt = token({ aal: 'aal1' })
  const challenge = 'dddddddd-dddd-4000-8000-dddddddddddd'
  for (const aal of ['aal1', 'aal2']) {
    const elevated = token({ aal })
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: challenge }))
      .mockResolvedValueOnce(Response.json({ access_token: elevated, expires_in: 60 }))
      .mockResolvedValueOnce(Response.json(identity))
    const result = await verifyCode(approved, jwt, factor, '123456', send)
    expect(send).toHaveBeenNthCalledWith(
      1,
      origin + '/auth/v1/factors/' + factor + '/challenge',
      expect.objectContaining({ method: 'POST', redirect: 'error' }),
    )
    expect(send).toHaveBeenNthCalledWith(
      2,
      origin + '/auth/v1/factors/' + factor + '/verify',
      expect.objectContaining({
        body: JSON.stringify({ code: '123456', challenge_id: challenge }),
      }),
    )
    expect(send).toHaveBeenNthCalledWith(
      3,
      origin + '/auth/v1/user',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer ' + elevated }),
      }),
    )
    if (aal === 'aal1') expect(result).toBeNull()
    else expect(result?.token).toBe(elevated)
  }
})
it('handles wrong codes and expired challenges without opening the kitchen', async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: owner }))
    .mockResolvedValueOnce(new Response(null, { status: 422 }))
  expect(await verifyCode(approved, token(), factor, 'invalid', send)).toBeNull()
  expect(await verifyCode(approved, token({ exp: 0 }), factor, '123456', send)).toBeNull()
  expect(send).not.toHaveBeenCalled()
  expect(await verifyCode(approved, token(), factor, '123456', send)).toBeNull()
  expect(send).toHaveBeenCalledTimes(2)
})
it('signs out only this session and leaves V1 active', async () => {
  const jwt = token()
  const send = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 }))
  await logout(approved, jwt, send)
  expect(send).toHaveBeenCalledWith(
    origin + '/auth/v1/logout?scope=local',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer ' + jwt }),
    }),
  )
})

it('never reads or calls logout for tokens without a revocable session', async () => {
  const send = vi.fn()
  for (const session_id of [undefined, '', 'invalid', '00000000-0000-0000-0000-000000000000']) {
    const jwt = token({ session_id })
    await expect(hostedReadOnly(approved, jwt, send)).rejects.toThrow()
    await logout(approved, jwt, send)
  }
  expect(send).not.toHaveBeenCalled()
})
