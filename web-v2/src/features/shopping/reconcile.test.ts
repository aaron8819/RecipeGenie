import { it, expect } from 'vitest'
import { coverage } from './reconcile'
const number = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) })
function compare(quantity: object, part: object) {
  return coverage('beans', [{ location: 'items', quantity: { unit: 'can', ...quantity } }], {
    comparisonVersion: 2,
    parts: [{ purchaseKey: 'beans', materialKey: 'beans', unit: 'can', ...part }],
  })
}
it('requires matching package size and type before comparing exact counts', () => {
  const pkg = {
    type: 'can',
    size: { value: number(28, 2), unit: 'oz' },
    count: { kind: 'exact', value: number(2) },
  }
  const q = { exactPackageV1: pkg }
  const part = {
    kind: 'package',
    size: number(14),
    sizeUnit: 'oz',
    descriptor: 'can',
    amount: number(2),
  }
  expect(compare(q, part)).toBe(true)
  expect(compare(q, { ...part, amount: number(1) })).toBe(false)
  expect(compare(q, { ...part, size: number(15) })).toBe('review')
  expect(compare(q, { ...part, descriptor: 'jar' })).toBe('review')
  expect(compare(q, { ...part, sizeUnit: 'g' })).toBe('review')
})
it('matches both endpoints of a range without guessing or rounding', () => {
  const q = { exactQuantityV1: { kind: 'range', start: number(1, 2), end: number(1) } }
  const part = { kind: 'range', minimum: number(2, 4), maximum: number(1) }
  expect(compare(q, part)).toBe(true)
  expect(compare(q, { ...part, maximum: number(2) })).toBe('review')
  expect(compare(q, { ...part, minimum: number(1, 3) })).toBe('review')
  expect(compare(q, { kind: 'scalar', amount: number(1) })).toBe('review')
})
