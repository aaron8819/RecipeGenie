import { expect, it } from 'vitest'
import { monthlyMeals, calendar, groupMeals, midnight } from './kitchen-journal'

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

it('shows newest meals first across weeks without reordering the chart', () => {
  const meals = [30, 3, 10, 7].map((day, id) => ({
    id, at: new Date(2026, day === 30 ? 10 : 11, day, 12).toISOString(), recipe: null,
  }))
  const weeks = groupMeals(calendar(new Date(2026, 11, 15), 1), meals)
  const first = weeks[0]
  expect(monthlyMeals(weeks, new Date(2026, 11, 1)).map(m => m.id)).toEqual([2, 3, 1])
  expect(weeks[0]).toBe(first)
})
