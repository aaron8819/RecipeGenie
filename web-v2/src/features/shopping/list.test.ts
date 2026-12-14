import { it, expect } from 'vitest'
import { buildList, decode, listText, type Picked } from './list'
import type { Measure } from '../../domain/quantities/quantity'
import { shoppingDishes } from '../recipes/read'
function pick(key: string, ...amounts: Measure[]): Picked {
  return {
    key,
    label: key,
    dish: {
      id: key,
      name: key,
      photo: null,
      ingredients: amounts.map((measure) => ({ name: 'Beans', measure })),
    },
  }
}
it('preserves exact fractions, ranges and individual contributions', () => {
  const rows = buildList(
    [
      pick('Mon', { amount: '½', unit: 'cup' }, { amount: '⅓', unit: 'cup' }),
      pick('Tue', { amount: '1/6', end: '1', unit: 'cup' }),
    ],
    []
  )
  expect(rows[0].amount).toBe('1–1 5/6 cups')
  expect(rows[0].sources).toHaveLength(3)
  expect(listText(rows)).toContain('1–1 5/6 cups Beans')
})
it('keeps fixed packages, different units, and qualitative measures separate', () => {
  const a = { amount: '1', unit: 'can', packageSize: '14 oz' }
  const rows = buildList(
    [
      pick(
        'Mon',
        a,
        a,
        { ...a, packageSize: '15 oz' },
        { amount: '½', unit: 'cup' },
        { wording: 'To taste' }
      ),
    ],
    []
  )
  expect(rows.map((r) => r.amount)).toEqual([
    '2 (14 oz) cans',
    '1 (15 oz) can',
    '½ cup',
    'To taste',
  ])
})
it('invalidates checked coverage for a new occurrence, independent of ordering', () => {
  const a = pick('Mon', { amount: '1' }),
    b = pick('Tue', { amount: '1' })
  const both = buildList([a, b], [])[0]
  expect(both.coverage).not.toBe(buildList([a], [])[0].coverage)
  expect(buildList([b, a], [])[0].coverage).toBe(both.coverage)
})
it('combines the sample catalog and keeps typed extras independent', () => {
  const meals = shoppingDishes().map((dish) => ({ dish, key: dish.id, label: dish.name }))
  const rows = buildList(meals, [
    { aisle: 'Other', id: 'manual', name: 'Sea salt', amount: '1 bag' },
  ])
  expect(rows.filter((r) => r.name === 'Sea salt')).toHaveLength(2)
  expect(rows.find((r) => r.name === 'Vegetable stock')?.amount).toBe('8–9 cups')
  expect(rows.find((r) => r.name === 'Olive oil')?.sources.length).toBeGreaterThan(5)
  expect(() => decode('{"weeks":[],"pantry":[]}')).toThrow()
})
it('converts compatible units while showing original amounts in sources', () => {
  const rows = buildList(
    [
      pick(
        'A',
        { amount: '1', unit: 'lb' },
        { amount: '4', unit: 'oz' },
        { amount: '½', unit: 'cup' },
        { amount: '1', unit: 'tbsp' }
      ),
    ],
    []
  )
  expect(rows.map((r) => r.amount)).toEqual(['20 oz', '27 tsp'])
  expect(rows[1].sources[0].amount).toBe('½ cup')
})
