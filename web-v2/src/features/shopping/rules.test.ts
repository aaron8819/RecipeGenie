import { it, expect } from 'vitest'
import { decode, buildList, emptyTrip, type Picked } from './list'
import { initial, parts, reason, activeTrip } from './rules'
const p: Picked = {
  key: 'box',
  label: 'Risotto',
  dish: {
    name: 'Risotto',
    id: '1',
    photo: null,
    yield: 4,
    ingredients: [
      { name: 'Arborio rice', measure: { amount: '1', unit: 'cup' } },
      { name: 'Cilantro', optional: true, measure: { wording: 'As needed' } },
      { name: 'Stock', measure: { amount: '3', end: '4', unit: 'cup' } },
      { name: 'Beans', measure: { amount: '½', unit: 'can', packageSize: '15 oz' } },
    ],
  },
}
it('scales ranges and counts but never package sizes or optional defaults', () => {
  const selection = { ...initial(p), count: 8 }
  expect(parts(p, selection).map((i) => i.row.amount)).toEqual([
    '2 cups',
    'As needed',
    '6–8 cups',
    '1 (15 oz) can',
  ])
  const rows = buildList([p], [], { box: selection })
  expect(rows).toHaveLength(3)
  expect(rows.some((r) => r.name === 'Cilantro')).toBe(false)
})
it('respects independent family and phrase rules without catching bell peppers or manual additions', () => {
  const b = {
    ...decode(''),
    staples: ['Arborio rice'],
    families: ['Salt'],
    excluded: ['olive oil'],
  }
  const row = parts(p, initial(p))[0].row
  expect(reason(row, b)).toBe('In pantry')
  expect(reason({ ...row, manual: true }, b)).toBe('')
  for (const name of ['Sea salt', 'Extra virgin olive oil'])
    expect(reason({ ...row, name }, b)).toContain('Usually skip')
  for (const name of ['Black pepper', 'Bell pepper', 'Salted butter', 'Garlic salt'])
    expect(reason({ ...row, name }, b)).toBe('')
})
it('keeps saved trips separate and respects an explicit choice', () => {
  const saved = decode(JSON.stringify({ weeks: { a: emptyTrip(), b: emptyTrip() }, pantry: [] }))
  expect(activeTrip(saved, 'a')).toBe('a')
  expect(activeTrip({ ...saved, active: 'a' }, 'b')).toBe('a')
  expect(() => decode(JSON.stringify({ ...saved, active: 'nope' }))).toThrow()
})
