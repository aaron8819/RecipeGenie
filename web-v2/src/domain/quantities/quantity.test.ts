import { describe, it, expect } from 'vitest'
import { formatMeasure, scaleAll } from './quantity'
describe('authored amounts', () => {
  it('never compounds rounding', () => {
    const original = { amount: '½', unit: 'tsp' }
    expect([3, 7, 3, 4].map((n) => formatMeasure(original, 4, n))).toEqual([
      '⅜ tsp',
      '⅞ tsp',
      '⅜ tsp',
      '½ tsp',
    ])
  })
  it('scales ranges and fixed packages', () => {
    expect(formatMeasure({ amount: '1 1/2', end: '2', unit: 'cup' }, 4, 2)).toBe('¾–1 cup')
    expect(formatMeasure({ amount: '2', packageSize: '15 oz', unit: 'can' }, 4, 2)).toBe(
      '1 (15 oz) can'
    )
    expect(formatMeasure({ wording: 'To taste' }, 4, 2)).toBe('To taste')
  })
  it('preserves decimals, mixed numbers and item yields', () => {
    expect(formatMeasure({ amount: '1.50' }, 12, 12)).toBe('1.50')
    expect(formatMeasure({ amount: '1½' }, 12, 6)).toBe('¾')
    expect(formatMeasure({ amount: '1' }, 12, 1)).toBe('1/12')
  })
  it('rejects a whole adjustment if any amount is invalid', () => {
    expect(() => scaleAll([{ amount: '2' }, { amount: '1/0' }], 4, 3)).toThrow()
    expect(() => scaleAll([{ amount: '1' }], 4, 101)).toThrow()
    expect(() => formatMeasure({ amount: '99999999' }, 1, 100)).toThrow()
  })
})
