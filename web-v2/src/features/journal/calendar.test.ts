import { expect, it } from 'vitest'
import { calendar, groupMeals, midnight } from './calendar'
import { journalReads } from './reads'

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
const owner = 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa'
const at = '2026-03-02T12:00:00+00:00'
const data = Array.from({ length: 551 }, (_, i) => ({
  id: 551 - i,
  user_id: owner,
  recipe_uuid: owner,
  date_made: at,
}))
it('pages tied timestamps using a decreasing ID and a bounded owner query', async () => {
  let offset = 0
  const source = journalReads(owner, async (path) => {
    const q = new URL(path, 'http://localhost').searchParams
    expect(q.get('user_id')).toBe('eq.' + owner)
    expect(q.get('order')).toBe('date_made.desc,id.desc')
    expect(q.getAll('date_made')).toEqual(['gte.start', 'lt.end'])
    if (offset)
      expect(q.get('or')).toBe(
        '(date_made.lt.' + at + ',and(date_made.eq.' + at + ',id.lt.' + (552 - offset) + '))'
      )
    const page = data.slice(offset, offset + 200)
    offset += page.length
    return Response.json(page)
  })
  const events = await source.events('start', 'end')
  expect(new Set(events.map((e) => e.id)).size).toBe(551)
  expect(events).toHaveLength(551)
})
it('rejects incomplete pages, repeated cursors and foreign titles', async () => {
  let page = 0
  await expect(
    journalReads(owner, async () =>
      page++ ? new Response(null, { status: 500 }) : Response.json(data.slice(0, 200))
    ).events('start', 'end')
  ).rejects.toThrow()
  await expect(
    journalReads(owner, async () => Response.json(data.slice(0, 200))).events('start', 'end')
  ).rejects.toThrow()
  await expect(
    journalReads(owner, async () => Response.json([{ ...data[0], user_id: 'other' }])).titles([
      owner,
    ])
  ).rejects.toThrow()
})
it('preserves Sunday and distinguishes missing titles from failures', async () => {
  const source = journalReads(owner, async (path) =>
    Response.json(path.includes('user_config') ? [{ user_id: owner, week_start_day: 0 }] : [])
  )
  expect(await source.weekStart()).toBe(0)
  expect(await source.titles([owner])).toEqual({})
  await expect(source.titles(Array(51).fill(owner))).rejects.toThrow()
})
