import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hostedConfig, hostedOptions, open, seal } from './hosted-session'
import { accountMode } from './local'
vi.mock('server-only', () => ({}))
const host = 'synthetic-preview.vercel.app'
const headers = new Headers({ host, origin: 'https://' + host, 'x-forwarded-proto': 'https' })
beforeEach(() => {
  vi.stubEnv('VERCEL_URL', host)
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('RG_V2_SOURCE', 'hosted-readonly')
  vi.stubEnv('RG_V2_PROJECT_REF', 'eyaoahwzixqetjgfghsh')
  vi.stubEnv('RG_V2_OWNER_EMAIL', 'owner@example.test')
  vi.stubEnv('RG_V2_OWNER', 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa')
  vi.stubEnv('RG_V2_PUBLISHABLE_KEY', 'sb_publishable_synthetic_example_only')
  vi.stubEnv('RG_V2_COOKIE_KEY', 'ab'.repeat(32))
  vi.stubEnv('RG_V2_LOCAL_KEY', undefined)
  vi.stubEnv('RG_V2_WRITE_OWNERS', undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})
it('only permits requests to the exact HTTPS deployment and same-origin actions', () => {
  expect(accountMode()).toBe(true)
  expect(hostedConfig(headers, true)).toBeTruthy()
  for (const name of ['host', 'origin', 'x-forwarded-proto']) {
    const bad = new Headers(headers)
    bad.delete(name)
    expect(() => hostedConfig(bad, true)).toThrow()
  }
  vi.stubEnv('VERCEL_ENV', 'production')
  expect(() => hostedConfig(headers)).toThrow()
  vi.stubEnv('RG_V2_SOURCE', undefined)
  expect(accountMode).toThrow()
})
it.each([
  'RG_V2_PROJECT_REF',
  'RG_V2_OWNER',
  'RG_V2_PUBLISHABLE_KEY',
  'RG_V2_COOKIE_KEY',
  'RG_V2_LOCAL_KEY',
  'RG_V2_WRITE_OWNERS',
])('rejects invalid %s', (name) => {
  vi.stubEnv(name, 'unexpected')
  expect(() => hostedConfig(headers)).toThrow()
})
it('encrypts cookies, detects tampering and expires across instances', () => {
  vi.useFakeTimers()
  const config = hostedConfig(headers)
  const sealed = seal(config, { token: 'private', seconds: 7200 })
  expect(hostedOptions).toMatchObject({
    secure: true,
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
  })
  expect(sealed.value).not.toContain('private')
  expect(sealed.lifetime).toBe(3600)
  expect(open(hostedConfig(headers), sealed.value)?.token).toBe('private')
  expect(open(config, sealed.value.slice(1))).toBeNull()
  expect(open({ ...config, context: Buffer.from('different') }, sealed.value)).toBeNull()
  vi.advanceTimersByTime(3600000)
  expect(open(config, sealed.value)).toBeNull()
})
it('limits pending challenges to five minutes', () => {
  const config = hostedConfig(headers)
  expect(seal(config, { token: 'private', factor: 'pending', seconds: 3600 }).lifetime).toBe(300)
})
it('isolates qualification to a configured UUID and invalidates prior cookies', () => {
  const read = hostedConfig(headers)
  const session = seal(read, { token: 'private', seconds: 60 })
  vi.stubEnv('RG_V2_TEST_RECIPE_ID', 'eeeeeeee-eeee-4000-8000-eeeeeeeeeeee')
  expect(() => hostedConfig(headers)).toThrow()
  vi.stubEnv('RG_V2_SOURCE', 'hosted-qualification')
  const test = hostedConfig(headers)
  expect(open(test, session.value)).toBeNull()
  expect(test.testRecipe).toBe('eeeeeeee-eeee-4000-8000-eeeeeeeeeeee')
  vi.stubEnv('RG_V2_TEST_RECIPE_ID', undefined)
  expect(() => hostedConfig(headers)).toThrow()
})
