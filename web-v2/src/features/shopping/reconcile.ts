import { record } from '../recipes/row'
import { grocery } from './rules'

type Row = Record<string, unknown>
const salt = ['salt', 'sea salt', 'kosher salt', 'maldon salt', 'table salt']
const pepper = [
  'black pepper',
  'ground black pepper',
  'freshly ground black pepper',
  'cracked black pepper',
]
const rice = [
  'rice',
  'arborio rice',
  'basmati rice',
  'brown rice',
  'jasmine rice',
  'long grain rice',
  'white rice',
]
const oregano = ['oregano', 'dried oregano']
function names(value: unknown) {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string' && v.trim()))
    throw Error('Invalid matching keys')
  return value.map(grocery)
}
export function savedRules(pantry: string[], preferences: Row) {
  const stocked = new Set(pantry.map(grocery))
  const excluded = new Set(names(preferences.excludedIngredientKeys ?? []))
  for (const flag of [preferences.excludeSaltVariants, preferences.excludeBlackPepperVariants]) {
    if (flag !== undefined && typeof flag !== 'boolean') throw Error('Invalid exclusion preference')
  }
  return (purchase: string, item: Row) => {
    const key = grocery(purchase)
    const matches = names(item.pantryMatchKeys ?? [])
    const family = salt.includes(key)
      ? 'salt'
      : pepper.includes(key)
      ? 'black-pepper'
      : rice.includes(key)
      ? 'rice'
      : item.familyKey ?? item.exclusionFamily
    if (
      [key, ...matches].some((k) => stocked.has(k)) ||
      (family === 'rice' && stocked.has('rice')) ||
      (family === 'salt' && salt.some((k) => stocked.has(k))) ||
      (family === 'black-pepper' && pepper.some((k) => stocked.has(k)))
    )
      return { location: 'already_have', reason: 'stock' } as const
    const skip = excluded.has(key)
      ? key
      : oregano.includes(key)
      ? oregano.find((k) => excluded.has(k))
      : undefined
    if (skip) return { location: 'excluded', reason: 'skip:' + skip } as const
    if (
      (family === 'salt' && preferences.excludeSaltVariants) ||
      (family === 'black-pepper' && preferences.excludeBlackPepperVariants)
    )
      return { location: 'excluded', reason: 'family:' + family } as const
    return { location: 'items', reason: 'needed' } as const
  }
}

// Compare like units using integer arithmetic. Never infer coverage from a rounded display value.
function rational(value: unknown) {
  const { numerator: n, denominator: d } = record(value)
  if (
    typeof n !== 'string' ||
    typeof d !== 'string' ||
    !/^\d{1,30}$/.test(n) ||
    !/^\d{1,30}$/.test(d) ||
    BigInt(d) === 0n
  )
    throw Error('Invalid purchase amount')
  return { n: BigInt(n), d: BigInt(d) }
}
function required(q: Row) {
  if (q.exactQuantityV1) {
    const exact = record(q.exactQuantityV1)
    if (exact.kind !== 'exact' || exact.qualifier) return
    return rational(exact.value)
  }
  if (typeof q.amount !== 'number' || !/^\d{1,8}(?:\.\d{1,8})?$/.test(String(q.amount))) return
  const [whole, decimal = ''] = String(q.amount).split('.')
  return { n: BigInt(whole + decimal), d: 10n ** BigInt(decimal.length) }
}
function fraction(value: unknown) {
  const { n, d } = rational(value)
  let a = n,
    b = d
  while (b) [a, b] = [b, a % b]
  return [String(n / a), String(d / a)]
}
// V1 stores acknowledgements in the exact base unit of each supported dimension.
function scalar(unit: string, amount: { n: bigint; d: bigint }) {
  const base = unit === 'count' ? '' : unit
  const conversions = new Map<string, [string, bigint]>([
    ['cup', ['tsp', 48n]],
    ['tbsp', ['tsp', 3n]],
    ['kg', ['g', 1000n]],
    ['l', ['ml', 1000n]],
  ])
  const [target, factor] = conversions.get(base) ?? [base, 1n]
  return { key: JSON.stringify([target, 'scalar']), amount: { n: amount.n * factor, d: amount.d } }
}
function comparable(part: Row) {
  const unit = part.unit
  if (typeof unit !== 'string') return
  if (part.kind === 'token' && part.token === 'unspecified' && !unit)
    return { key: 'reminder', amount: { n: 1n, d: 1n } }
  if (part.kind === 'scalar') return scalar(unit, rational(part.amount))
  if (part.kind === 'package') {
    if (
      typeof part.descriptor !== 'string' ||
      !part.descriptor ||
      typeof part.sizeUnit !== 'string' ||
      !part.sizeUnit ||
      !part.size
    )
      return
    const size = fraction(part.size)
    if (size[0] === '0') return
    return {
      key: JSON.stringify([unit, 'package', part.descriptor, size, part.sizeUnit]),
      amount: rational(part.amount),
    }
  }
  if (part.kind === 'range') {
    const lo = rational(part.minimum),
      hi = rational(part.maximum)
    if (lo.n * hi.d > hi.n * lo.d) return
    return {
      key: JSON.stringify([unit, 'range', fraction(part.minimum), fraction(part.maximum)]),
      amount: { n: 1n, d: 1n },
    }
  }
}
function requirement(q: Row) {
  const unit = q.unit
  if (typeof unit !== 'string') return
  if (q.exactPackageV1) {
    const pkg = record(q.exactPackageV1),
      count = record(pkg.count),
      size = record(pkg.size)
    if (count.kind !== 'exact' || count.qualifier) return
    return comparable({
      kind: 'package',
      unit,
      descriptor: pkg.type,
      size: size.value,
      sizeUnit: size.unit,
      amount: count.value,
    })
  }
  if (q.exactQuantityV1) {
    const exact = record(q.exactQuantityV1)
    if (exact.kind === 'range' && !exact.qualifier)
      return comparable({ kind: 'range', unit, minimum: exact.start, maximum: exact.end })
  }
  const amount = required(q)
  if (amount) return scalar(unit, amount)
}
type Need = { quantity: Row | null; location: string; uncertainMaterial?: boolean }
export function coverage(key: string, parts: Need[], basis: Row): boolean | 'review' {
  const needs = parts.filter((p) => p.location === 'items')
  if (!needs.length) return false
  if (basis.comparisonVersion !== 2 || !Array.isArray(basis.parts) || !basis.parts.length)
    return 'review'
  const balances = new Map<string, { n: bigint; d: bigint }>()
  function adjust(unit: string, n: bigint, d: bigint) {
    const prev = balances.get(unit) ?? { n: 0n, d: 1n }
    const denominator = prev.d * d
    if (denominator.toString().length > 256) return false
    balances.set(unit, { n: prev.n * d + n * prev.d, d: denominator })
    return true
  }
  for (const value of basis.parts) {
    const part = record(value)
    if (part.purchaseKey !== key || part.materialKey !== key) return 'review'
    const saved = comparable(part)
    if (!saved || !adjust(saved.key, saved.amount.n, saved.amount.d)) return 'review'
  }
  for (const part of needs) {
    if (part.uncertainMaterial) return 'review'
    const need = part.quantity
      ? requirement(part.quantity)
      : { key: 'reminder', amount: { n: 1n, d: 1n } }
    if (
      !need ||
      need.amount.n === 0n ||
      !balances.has(need.key) ||
      !adjust(need.key, -need.amount.n, need.amount.d)
    )
      return 'review'
  }
  return [...balances.values()].every((v) => v.n >= 0n)
}
