import { expect, it, vi } from 'vitest'
import { kitchenToday } from './planner-utils'

it('keeps Sunday evening in the same kitchen week across DST seasons', () => {
  vi.stubEnv('RG_V2_SOURCE', 'hosted-readonly')
  try {
    expect(kitchenToday(new Date('2026-12-14T05:30Z'))).toBe('2026-12-13')
    expect(kitchenToday(new Date('2026-07-13T04:30Z'))).toBe('2026-07-12')
    expect(kitchenToday(new Date('2026-07-13T05:30Z'))).toBe('2026-07-13')
  } finally {
    vi.unstubAllEnvs()
  }
})
