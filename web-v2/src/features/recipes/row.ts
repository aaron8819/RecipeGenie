import { isScalableAmount } from '../../domain/quantities/quantity'
import type { Ingredient, Recipe } from './model'
import { uuid } from './collection'
function invalid(): never {
  throw Error('Invalid cookbook data')
}
export function record(x: unknown): Record<string, unknown> {
  if (!x || typeof x !== 'object' || Array.isArray(x)) invalid()
  return x as Record<string, unknown>
}
function text(x: unknown) {
  return typeof x === 'string' ? x : invalid()
}
function strings(x: unknown) {
  return Array.isArray(x) ? x.map(text) : invalid()
}
function label(x: unknown) {
  return x === null ? null : text(x)
}
function rational(value: unknown) {
  const r = record(value)
  const n = text(r.numerator),
    d = text(r.denominator)
  if (!/^[1-9]\d{0,11}$/.test(n) || !/^[1-9]\d{0,11}$/.test(d)) invalid()
  return n + '/' + d
}
export function ingredient(value: unknown): Ingredient {
  const i = record(value)
  const name = [text(i.item), i.modifier ? text(i.modifier) : ''].filter(Boolean).join(', ')
  const alternatives = i.alternatives ? strings(i.alternatives) : undefined
  const unit = text(i.authoredUnit ?? i.unit)
  const pkg = i.packageV1 ? record(i.packageV1) : null
  if (pkg && pkg.version !== 1) invalid()
  const q = pkg ? record(pkg.count) : i.quantityV1 ? record(i.quantityV1) : null
  const raw = typeof i.amount === 'number' ? String(i.amount) : text(i.amount ?? '')
  if (q && q.version !== 1) invalid()
  if (q?.kind === 'exact' || q?.kind === 'range') {
    const size = pkg ? record(pkg.size) : null
    return {
      name,
      alternatives,
      measure: {
        amount: rational(q.kind === 'exact' ? q.value : q.start),
        end: q.kind === 'range' ? rational(q.end) : undefined,
        authored: text(q.authored),
        qualifier: q.qualifier ? text(q.qualifier) : undefined,
        unit: pkg ? text(pkg.authoredType ?? pkg.type) : unit,
        packageSize: size
          ? text(size.lexeme) + ' ' + text(size.authoredUnit ?? size.unit)
          : undefined,
      },
    }
  }
  if (pkg) invalid()
  if (!q && raw && isScalableAmount(raw))
    return { name, alternatives, measure: { amount: raw, unit } }
  if (q && q.kind !== 'qualitative' && q.kind !== 'unparsed') invalid()
  return {
    name,
    alternatives,
    measure: {
      wording: [q ? text(q.authored) : raw, unit].filter(Boolean).join(' '),
      fixed: q ? q.kind === 'unparsed' : !!raw,
    },
  }
}
export function mapRecipe(row: Record<string, unknown>, detail: boolean): Recipe {
  const id = text(row.recipe_uuid)
  const sections = row.ingredient_sections
  const minutes = row.total_time_minutes
  const yieldInfo = row.yield_metadata ? record(row.yield_metadata) : null
  if (
    !uuid.test(id) ||
    !Array.isArray(sections) ||
    typeof row.servings !== 'number' ||
    (minutes !== null && typeof minutes !== 'number') ||
    (row.favorite !== null && typeof row.favorite !== 'boolean')
  )
    invalid()
  const steps = detail ? row.instruction_sections : []
  if (!Array.isArray(steps)) invalid()
  let count = row.servings
  if (yieldInfo) {
    const [n, d] = rational(yieldInfo.scalingBasis).split('/').map(Number)
    count = n / d
    if (yieldInfo.version !== 1 || !Number.isInteger(count)) invalid()
  }
  return {
    id,
    name: text(row.name),
    category: text(row.category),
    tags: strings(row.tags ?? []),
    favorite: row.favorite ?? false,
    minutes,
    yield: count,
    kind: yieldInfo?.kind === 'items' ? 'pieces' : 'servings',
    photo: null,
    lastMade: null,
    timesMade: 0,
    revision: text(row.updated_at ?? id),
    authoredYield: !!yieldInfo,
    description: yieldInfo ? text(yieldInfo.authoredText) : '',
    notes: detail ? strings(row.notes) : [],
    ingredients: sections.map((s) => {
      const g = record(s)
      if (!Array.isArray(g.ingredients)) invalid()
      return {
        label: label(g.label),
        items: g.ingredients.map((item) => {
          const parsed = ingredient(item)
          return detail ? { ...parsed, stored: record(item) } : parsed
        }),
      }
    }),
    method: steps.map((s) => {
      const g = record(s)
      return { label: label(g.label), steps: strings(g.steps) }
    }),
  }
}
