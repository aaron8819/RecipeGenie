import { expect, it } from 'vitest'
import { calendar, groupMeals, midnight } from './kitchen-journal'

it('uses Sunday zero and a partial final week across New Year', () => {
  const today = new Date(2027, 0, 3, 19)
  const sunday = calendar(today, 0)
  expect(sunday.weeks).toHaveLength(7)
  expect(sunday.weeks[6].start).toEqual(new Date(2027, 0, 3))
  expect(calendar(today, 1).weeks[6].start).toEqual(new Date(2026, 11, 28))
  expect(sunday.end).toEqual(new Date(2027, 0, 4))
  expect(groupMeals(sunday, []).map((w) => w.items.length)).toEqual([0, 0, 0, 0, 0, 0, 0])
})
it('counts each occurrence exactly once across spring and autumn clock changes', () => {
  for (const day of [new Date(2026, 2, 9), new Date(2026, 10, 2)]) {
    const range = calendar(day, 1)
    const dates = [
      midnight(range.start, -1),
      range.start,
      ...range.weeks.slice(1).map((w) => w.start),
      day,
      range.end,
    ]
    const groups = groupMeals(
      range,
      dates.map((d, id) => ({ id, at: d.toISOString(), recipe: null }))
    )
    expect(groups.map((w) => w.items.length)).toEqual([1, 1, 1, 1, 1, 1, 2])
    expect(groups[6].items.map((m) => m.id)).toEqual([8, 7])
    for (const w of groups) expect(w.start.getHours()).toBe(0)
  }
})
