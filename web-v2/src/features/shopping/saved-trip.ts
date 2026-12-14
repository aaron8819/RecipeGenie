import { savedRules, coverage } from './reconcile'
import { sumAmounts } from '../../domain/quantities/quantity'
import { record } from '../recipes/row'
type Row = Record<string, unknown>
// Preserve source keys and quantities. A saved trip is independent of today's recipe order.
export function tripInventory(doc: Row) {
  if (typeof doc.schemaVersion !== 'number' || ![1, 2, 3, 4].includes(doc.schemaVersion))
    throw Error('Unknown trip version')
  const manual = doc.manualItems
  if (!Array.isArray(manual)) throw Error('Invalid manual items')
  const ids = new Set<string>()
  for (const value of manual) {
    const item = record(value)
    if (
      typeof item.id !== 'string' ||
      !item.id.trim() ||
      ids.has(item.id) ||
      typeof item.checked !== 'boolean'
    )
      throw Error('Invalid manual item')
    ids.add(item.id)
  }
  const sources = Object.entries(record(doc.recipeEntries)).map(([id, value]) => {
    const entry = record(value)
    if (
      entry.recipeId !== id ||
      !Array.isArray(entry.ingredients) ||
      typeof entry.selectedServings !== 'number' ||
      !Number.isFinite(entry.selectedServings) ||
      entry.selectedServings <= 0
    )
      throw Error('Invalid shopping source')
    const ingredients = entry.ingredients.map((value: unknown) => {
      const ingredient = record(value)
      const key =
        doc.schemaVersion === 1 || doc.schemaVersion === 2
          ? ingredient.ingredientKey
          : ingredient.purchaseKey
      if (
        typeof key !== 'string' ||
        !key ||
        typeof ingredient.aggregateKey !== 'string' ||
        !ingredient.aggregateKey
      )
        throw Error('Invalid purchase identity')
      return { key, aggregate: ingredient.aggregateKey, quantity: ingredient.quantity }
    })
    return { id, servings: entry.selectedServings, ingredients }
  })
  const overrides = record(doc.itemOverrides)
  for (const override of Object.values(overrides)) record(override)
  return { sources, manual, overrides }
}

// Only combine plain, like-unit amounts. Keep exact packages, ranges and unknowns intact.
function savedAmounts(group: Purchase) {
  if ('correction' in group) return [group.correction]
  const amounts = group.parts.map((p) => p.quantity)
  if (
    amounts.length < 2 ||
    !amounts[0]?.unit ||
    group.parts.some((p) => p.location !== group.parts[0].location)
  )
    return amounts
  const unit = amounts[0].unit
  const values: string[] = []
  for (const q of amounts) {
    if (
      !q ||
      q.unit !== unit ||
      Object.keys(q).some((k) => k !== 'amount' && k !== 'unit') ||
      typeof q.amount !== 'number' ||
      q.amount <= 0 ||
      !/^\d{1,8}(?:\.\d{1,8})?$/.test(String(q.amount))
    )
      return amounts
    values.push(String(q.amount))
  }
  return [{ amount: sumAmounts(values), unit }]
}
function text(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Missing purchase label')
  return value
}
function bucket(value: unknown) {
  if (value !== 'items' && value !== 'already_have' && value !== 'excluded')
    throw Error('Invalid purchase location')
  return value
}
function quantity(value: unknown) {
  if (value === null) return null
  const q = record(value)
  if (
    typeof q.unit !== 'string' ||
    (q.amount !== null &&
      (typeof q.amount !== 'number' || !Number.isFinite(q.amount) || q.amount < 0))
  )
    throw Error('Invalid saved quantity')
  return q
}
type Part = {
  recipe?: string
  manual?: string
  servings?: number
  name: string
  quantity: Row | null
  location: ReturnType<typeof bucket> | 'suppressed'
  previousChecked: boolean
  aggregate?: string
  reason?: string
  uncertainMaterial?: boolean
}
type Purchase = {
  ref: string
  parts: Part[]
  correction?: Row | null
  label?: string
  checked: boolean | 'review'
}

// Match V1's initialized shopping projection, including quotes and delimiters in keys.
function purchaseRef(key: string) {
  return 'derived:' + JSON.stringify(['purchase', key])
}

// A saved trip can have an aisle order independent of when groceries were added.
function orderPurchases(groups: Map<string, Purchase>, doc: Row) {
  const preferences = record(doc.preferences)
  const sequences = record(preferences.ingredientOrderByCategory ?? {})
  const preferred = preferences.categoryOrder ?? []
  if (!Array.isArray(preferred)) throw Error('Invalid aisle order')
  const defaults = ['produce', 'deli', 'bakery', 'protein', 'dairy', 'pantry', 'frozen', 'misc']
  const categories = new Set([...preferred, ...defaults, ...Object.keys(sequences)])
  const ordered = new Map<string, Purchase>()
  for (const category of categories) {
    if (typeof category !== 'string') throw Error('Invalid aisle')
    if (!Object.hasOwn(sequences, category)) continue
    const keys = sequences[category]
    if (!Array.isArray(keys)) throw Error('Invalid shopping order')
    for (const key of keys) {
      const ref = purchaseRef(text(key))
      const group = groups.get(ref)
      if (group) ordered.set(ref, group)
    }
  }
  for (const [ref, group] of groups) ordered.set(ref, group)
  return ordered
}

// Current recipes can identify missing links but never supply quantities.
export function reconstructTrip(
  input: Row,
  knownRecipes?: ReadonlySet<string>,
  pantry: string[] = []
) {
  const doc = structuredClone(input)
  const { sources, manual, overrides } = tripInventory(doc)
  const classify = savedRules(pantry, record(doc.preferences))
  const initialized = doc.schemaVersion === 4
  const visibility = new Map(Object.entries(record(doc.tripVisibility ?? {})))
  const acknowledgements = new Map(Object.entries(record(doc.acknowledgements ?? {})))
  const groups = new Map<string, Purchase>()
  const unused = new Set(Object.keys(overrides))
  function add(ref: string, part: Part) {
    let group = groups.get(ref)
    if (!group) {
      group = { ref, parts: [], checked: initialized ? false : part.previousChecked }
      groups.set(ref, group)
    }
    group.parts.push(part)
    return group
  }
  function location(key: string, fallback: Part['location']) {
    return initialized && visibility.has(key) ? bucket(visibility.get(key)) : fallback
  }
  const entries = record(doc.recipeEntries)
  for (const source of sources) {
    const entry = record(entries[source.id])
    const ingredients = entry.ingredients as unknown[]
    const evidence = entry.sourceEvidence ? record(entry.sourceEvidence) : undefined
    const occurrences = evidence?.occurrences
    source.ingredients.forEach(({ key, aggregate, quantity: amount }, index) => {
      const override = Object.hasOwn(overrides, aggregate) ? record(overrides[aggregate]) : {}
      unused.delete(aggregate)
      if (override.checked !== undefined && typeof override.checked !== 'boolean')
        throw Error('Invalid checkmark')
      if (override.suppressed !== undefined && override.suppressed !== true)
        throw Error('Invalid suppression')
      const ingredient = record(ingredients[index])
      const rule = classify(key, ingredient)
      const raw =
        Array.isArray(occurrences) && occurrences[index] ? record(occurrences[index]).raw : null
      const alternatives = raw && typeof raw === 'object' ? record(raw).alternatives : undefined
      const uncertainMaterial =
        !raw ||
        typeof raw !== 'object' ||
        (alternatives != null && (!Array.isArray(alternatives) || alternatives.length > 0)) ||
        text(ingredient.displayName).includes('(or ')
      const fallback = override.suppressed
        ? initialized
          ? 'excluded'
          : 'suppressed'
        : override.bucket === undefined
        ? rule.location
        : bucket(override.bucket)
      const group = add(initialized ? purchaseRef(key) : 'derived:' + aggregate, {
        recipe: source.id,
        servings: source.servings,
        aggregate,
        name: text(ingredient.displayName),
        uncertainMaterial,
        reason:
          initialized && visibility.has(key)
            ? 'trip'
            : override.suppressed || override.bucket !== undefined
            ? 'override'
            : rule.reason,
        quantity: quantity(amount),
        location: location(key, fallback),
        previousChecked: override.checked === true,
      })
      if (initialized && ('quantity' in override || 'displayName' in override))
        throw Error('Unresolved initialized correction')
      if ('quantity' in override) group.correction = quantity(override.quantity)
      if ('displayName' in override) group.label = text(override.displayName)
    })
  }
  for (const raw of manual) {
    const item = record(raw)
    const id = text(item.id)
    let ref = 'manual:' + id
    let place: ReturnType<typeof bucket> = bucket(item.bucket)
    if (initialized) {
      const identity = record(item.identity)
      if (identity.removed !== undefined && typeof identity.removed !== 'boolean')
        throw Error('Invalid removal')
      if (identity.removed === true) continue
      const key = text(identity.purchaseKey)
      if (identity.meaning === 'extra' || identity.meaning === 'reminder') {
        ref = purchaseRef(key)
        if (visibility.has(key)) place = bucket(visibility.get(key))
      } else if (identity.meaning !== 'legacyIndependent') throw Error('Unknown manual purchase')
    }
    add(ref, {
      manual: id,
      reason: 'manual',
      name: text(item.displayName),
      quantity: quantity(item.quantity),
      location: place,
      previousChecked: item.checked === true,
    })
  }
  if (initialized) {
    for (const [key, ack] of acknowledgements) {
      const group = groups.get(purchaseRef(key))
      if (group && record(ack).basis != null)
        group.checked = coverage(key, group.parts, record(record(ack).basis))
    }
  }
  const ordered = initialized ? orderPurchases(groups, doc) : groups
  const purchases = [...ordered.values()].map((group) => {
    const first = group.parts[0]
    if (
      !initialized &&
      group.parts.some(
        (p) =>
          p.location !== first.location || (p.location === 'excluded' && p.reason !== first.reason)
      )
    ) {
      for (const p of group.parts) {
        p.location = 'items'
        p.reason = 'mixed'
      }
    }
    const location = group.parts.some((p) => p.location === 'items')
      ? 'items'
      : group.parts.some((p) => p.location === 'already_have')
      ? 'already_have'
      : first.location
    const active = group.parts.filter((p) => p.location === location)
    return { ...group, location, amounts: savedAmounts({ ...group, parts: active }) }
  })
  return {
    purchases,
    unmatchedOverrides: [...unused],
    missingRecipes: knownRecipes
      ? sources.filter((s) => !knownRecipes.has(s.id)).map((s) => s.id)
      : [],
    snapshot: doc,
  }
}
