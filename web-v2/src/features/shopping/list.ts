import { aisleFor, aisles } from './quick-add'
export { aisles }
import {
  scaleMeasure,
  scale,
  formatMeasure,
  sumAmounts,
  type Measure,
} from '../../domain/quantities/quantity'
export type Dish = {
  revision?: string
  archived?: boolean
  id: string
  name: string
  photo: number | null
  yield?: number
  ingredients: {
    name: string
    measure: Measure
    optional?: boolean
    section?: string | null
    alternatives?: string[]
  }[]
}
export type Picked = { key: string; dish: Dish; label: string }
export type Extra = { id: string; name: string; amount: string; aisle: string }
export type Selection = { revision?: string; count: number; omitted: string[] }
export type Trip = {
  selections?: Record<string, Selection>
  once?: string[]
  picks: string[]
  extras: Extra[]
  checked: string[]
}
export type Basket = {
  active?: string
  staples?: string[]
  excluded?: string[]
  families?: string[]
  order?: string[]
  weeks: Record<string, Trip>
  pantry: string[]
  preferences?: Record<string, string>
}
export type Row = {
  id: string
  name: string
  amount: string
  aisle: string
  coverage: string
  manual: boolean
  sources: { label: string; amount: string }[]
}

export function emptyTrip(): Trip {
  return { picks: [], extras: [], checked: [] }
}
function strings(v: unknown) {
  return Array.isArray(v) && v.every((s) => typeof s === 'string')
}
export function decode(raw: string): Basket {
  if (!raw) return { weeks: {}, pantry: [] }
  const basket: Basket = JSON.parse(raw)
  if (
    !strings(basket.pantry) ||
    [basket.staples, basket.excluded, basket.families, basket.order].some(
      (v) => v !== undefined && !strings(v)
    ) ||
    (basket.active !== undefined &&
      (typeof basket.active !== 'string' || !Object.hasOwn(basket.weeks, basket.active))) ||
    (basket.order &&
      (new Set(basket.order).size !== basket.order.length ||
        !aisles.every((a) => basket.order?.includes(a)) ||
        basket.order.some((a) => !a.trim()))) ||
    (basket.preferences !== undefined &&
      (!basket.preferences ||
        typeof basket.preferences !== 'object' ||
        Array.isArray(basket.preferences) ||
        Object.values(basket.preferences).some((a) => !(basket.order ?? aisles).includes(a)))) ||
    !basket.weeks ||
    typeof basket.weeks !== 'object' ||
    Array.isArray(basket.weeks)
  )
    throw Error('Invalid basket')
  for (const trip of Object.values(basket.weeks)) {
    if (
      !strings(trip.picks) ||
      (trip.once !== undefined && !strings(trip.once)) ||
      (trip.selections !== undefined &&
        (!trip.selections ||
          typeof trip.selections !== 'object' ||
          Array.isArray(trip.selections) ||
          Object.values(trip.selections).some(
            (s) =>
              !Number.isInteger(s.count) ||
              s.count < 1 ||
              s.count > 100 ||
              !strings(s.omitted) ||
              (s.revision !== undefined && typeof s.revision !== 'string')
          ))) ||
      !strings(trip.checked) ||
      !Array.isArray(trip.extras) ||
      trip.extras.some(
        (e) =>
          !e ||
          !strings([e.id, e.name, e.amount, e.aisle]) ||
          !(basket.order ?? aisles).includes(e.aisle)
      )
    )
      throw Error('Invalid trip')
  }
  return basket
}
const units = new Map<string, [string, number]>([
  ['lb', ['oz', 16]],
  ['kg', ['g', 1000]],
  ['l', ['ml', 1000]],
  ['cup', ['tsp', 48]],
  ['tbsp', ['tsp', 3]],
])
function convert(m: Measure): Measure {
  if ('wording' in m || m.packageSize || !m.unit) return m
  const conversion = units.get(m.unit)
  if (!conversion) return m
  const [unit, factor] = conversion
  return {
    ...m,
    unit,
    amount: scale(m.amount, 1, factor),
    end: m.end ? scale(m.end, 1, factor) : undefined,
  }
}
function combine(measures: Measure[]) {
  const first = measures[0]
  if (
    'amount' in first &&
    measures.some((m) => 'amount' in m && (m.unit ?? '') !== (first.unit ?? ''))
  )
    return combine(measures.map(convert))
  if (measures.length === 1 || 'wording' in first) return formatMeasure(first, 1, 1)
  const exact = measures.filter((m) => 'amount' in m)
  const amount = sumAmounts(exact.map((m) => m.amount))
  const end = exact.some((m) => m.end) ? sumAmounts(exact.map((m) => m.end ?? m.amount)) : undefined
  return formatMeasure({ ...first, amount, end, authored: undefined }, 1, 1)
}
export function buildList(
  picks: Picked[],
  extras: Extra[],
  selections: Record<string, Selection> = {},
  preferences?: Record<string, string>
): Row[] {
  const groups = new Map<
    string,
    { id: string; name: string; measures: Measure[]; sources: Row['sources']; keys: string[] }
  >()
  for (const pick of picks) {
    const selection = selections[pick.key]
    for (const [index, ingredient] of pick.dish.ingredients.entries()) {
      if (selection?.omitted.includes(String(index))) continue
      const { name } = ingredient
      const base = pick.dish.yield ?? 1
      const measure = scaleMeasure(ingredient.measure, base, selection?.count ?? base)
      const clean = name.trim().replace(/^Hot vegetable stock$/i, 'Vegetable stock')
      const keyFor = (unit: string) =>
        JSON.stringify([
          clean.toLowerCase(),
          ...('wording' in measure
            ? ['wording', measure.wording]
            : ['number', unit, measure.packageSize ?? '', measure.qualifier ?? '']),
        ])
      const unit = 'unit' in measure ? measure.unit ?? '' : ''
      const key = keyFor(
        'packageSize' in measure && measure.packageSize ? unit : units.get(unit)?.[0] ?? unit
      )
      const group = groups.get(key) ?? {
        id: keyFor(unit),
        name: clean,
        measures: [],
        sources: [],
        keys: [],
      }
      if (group.id !== keyFor(unit)) group.id = key
      group.measures.push(measure)
      const amount = formatMeasure(measure, 1, 1)
      group.sources.push({ label: pick.label, amount })
      group.keys.push(JSON.stringify([pick.key, amount]))
      groups.set(key, group)
    }
  }
  const rows: Row[] = Array.from(groups.values(), (g) => ({
    id: g.id,
    name: g.name,
    aisle: aisleFor(g.name, preferences),
    amount: combine(g.measures),
    sources: g.sources,
    manual: false,
    coverage: JSON.stringify([g.id, g.keys.sort()]),
  }))
  for (const extra of extras) rows.push({ ...extra, manual: true, coverage: extra.id, sources: [] })
  return rows.sort(
    (a, b) => aisles.indexOf(a.aisle) - aisles.indexOf(b.aisle) || a.name.localeCompare(b.name)
  )
}
export function toggle(ids: string[], key: string) {
  return ids.includes(key) ? ids.filter((id) => id !== key) : [...ids, key]
}
export function listText(rows: Row[], order = aisles) {
  return order
    .flatMap((a) => {
      const lines = rows
        .filter((r) => r.aisle === a)
        .map((r) => '□ ' + [r.amount, r.name].filter(Boolean).join(' '))
      return lines.length ? [a, ...lines, ''] : []
    })
    .join('\n')
    .trim()
}
