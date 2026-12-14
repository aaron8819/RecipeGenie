import { expect, it } from 'vitest'
import { membership, revise, weekDates, type Meal } from './schedule'
import { plannerStore } from './store'
const entries: Meal[] = [
  { id: 'a', day: 0, cooked: true },
  { id: 'b', day: null, cooked: false },
]
const ids = new Set(['a', 'b', 'c'])
it('anchors a Sunday week through the year boundary', () => {
  const days = weekDates('2027-01-01', 0)
  expect(days[0]).toBe('2026-12-27')
  expect(days[6]).toBe('2027-01-02')
  expect(weekDates('2027-01-01', 1)[0]).toBe('2026-12-28')
})
it('retains unassigned meals, supports shared dates and never sends made state in a schedule write', () => {
  expect(membership(entries)).toEqual({
    recipe_uuids: ['a', 'b'],
    day_assignment_recipe_uuids: { a: 0 },
  })
  const next = revise(entries, { kind: 'move', id: 'b', day: 0 }, ids)
  expect(membership(next).day_assignment_recipe_uuids).toEqual({ a: 0, b: 0 })
  expect(entries[1].day).toBeNull()
  expect(revise(next, { kind: 'remove', id: 'b' }, ids)).toEqual([entries[0]])
})
it('rejects duplicate recipes, missing recipes, invalid days and changes to cooked meals', () => {
  for (const id of ['a', 'foreign'])
    expect(() => revise(entries, { kind: 'add', id, day: 2 }, ids)).toThrow()
  expect(() => revise(entries, { kind: 'move', id: 'b', day: 7 }, ids)).toThrow()
  expect(() => revise(entries, { kind: 'remove', id: 'a' }, ids)).toThrow()
  expect(() => revise(entries, { kind: 'move', id: 'a', day: 1 }, ids)).toThrow()
})
it('adds available template meals without replacing dates or importing cooked state', () => {
  const next = revise(entries, { kind: 'apply', id: 'template' }, ids, [
    { id: 'a', day: 2, cooked: false },
    { id: 'c', day: 0, cooked: true },
    { id: 'missing', day: null, cooked: false },
  ])
  expect(next).toEqual([...entries, { id: 'c', day: 0, cooked: false }])
})
it('rejects foreign reads and stale updates without falling back to inserts', async () => {
  const store = plannerStore(
    'owner',
    async () => Response.json([{ user_id: 'other' }]),
    async (path, method, body) => {
      expect(method).toBe('PATCH')
      expect(path).toContain('user_id=eq.owner')
      expect(path).toContain('day_assignment_recipe_uuids=eq.')
      expect(body).not.toHaveProperty('scale')
      return Response.json([])
    }
  )
  await expect(store.templates()).rejects.toThrow('Invalid plan')
  await expect(
    store.schedule('2026-12-27', JSON.stringify([null, entries, 1, ['a']]), entries)
  ).rejects.toThrow('Plan changed')
})
