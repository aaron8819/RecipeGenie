import { expect, it, vi, afterEach } from 'vitest'
import { issue, lookup, revoke } from './pilot-session'
afterEach(() => {
  vi.useRealTimers()
})
it('rotates the session, expires it at the provider deadline and refuses replay', () => {
  vi.useFakeTimers()
  const first = issue('first', 7200)
  expect(first.lifetime).toBe(3600)
  const next = issue('second', 30, first.id)
  expect(lookup(first.id)).toBeUndefined()
  expect(lookup(next.id)?.token).toBe('second')
  vi.advanceTimersByTime(30000)
  expect(lookup(next.id)).toBeUndefined()
  const last = issue('third', 60)
  revoke(last.id)
  expect(lookup(last.id)).toBeUndefined()
})
it.each([0, -1, NaN, Infinity, 1.5])('rejects invalid lifetime %s', (seconds) => {
  expect(() => issue('bad', seconds)).toThrow()
})
