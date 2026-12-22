import { expect, it } from 'vitest'
import { reconstructTrip } from './saved-trip'

const cups = (amount: number) => ({ amount, unit: 'cup' })
function trip(schemaVersion: number) {
  const key = schemaVersion < 3 ? 'ingredientKey' : 'purchaseKey'
  const milk = { displayName: 'Milk', [key]: 'milk', aggregateKey: 'milk-cup', quantity: cups(1.5) }
  const extra = {
    id: 'extra',
    displayName: 'Milk',
    quantity: cups(1),
    checked: true,
    bucket: 'items',
    identity: { meaning: 'extra', purchaseKey: 'milk' },
  }
  return {
    schemaVersion,
    preferences: {},
    order: [],
    manualItems: [extra],
    itemOverrides: {},
    recipeEntries: {
      a: {
        recipeId: 'a',
        selectedServings: 8,
        ingredients: [
          milk,
          { ...milk, [key]: 'cream', displayName: 'Cream', aggregateKey: 'cream-cup' },
        ],
      },
      b: { recipeId: 'b', selectedServings: 2, ingredients: [{ ...milk, quantity: cups(0.5) }] },
    },
  }
}
it.each([1, 2, 3])(
  'v%i applies a correction once across two saved recipes and keeps manual milk separate',
  (version) => {
    const doc = {
      ...trip(version),
      itemOverrides: {
        'milk-cup': { quantity: cups(3), displayName: 'Whole milk', checked: true },
        'cream-cup': { suppressed: true },
        unlinked: { checked: true },
      },
    }
    const before = structuredClone(doc)
    const saved = reconstructTrip(doc, new Set(['a', 'b']))
    const current = [{ id: 'a', ingredients: ['cream', 'milk', 'eggs'] }]
    const changed = reconstructTrip(doc, new Set(current.map((r) => r.id)))
    expect(changed.missingRecipes).toEqual(['b'])
    expect(changed.purchases).toEqual(saved.purchases)
    expect(changed.unmatchedOverrides).toEqual(['unlinked'])
    expect(changed.purchases).toMatchObject([
      {
        label: 'Whole milk',
        checked: true,
        amounts: [cups(3)],
        parts: [
          { recipe: 'a', quantity: cups(1.5) },
          { recipe: 'b', quantity: cups(0.5) },
        ],
      },
      { parts: [{ location: 'suppressed' }] },
      { ref: 'manual:extra', amounts: [cups(1)], checked: true },
    ])
    expect(changed.snapshot).toEqual(before)
    changed.snapshot.manualItems = []
    expect(doc).toEqual(before)
  }
)
it('keeps explicit blank quantities distinct from no correction and never merges incompatible units', () => {
  const doc = trip(3)
  expect(reconstructTrip(doc).purchases[0].amounts).toEqual([{ amount: '2', unit: 'cup' }])
  expect(
    reconstructTrip({ ...doc, itemOverrides: { 'milk-cup': { quantity: null } } }).purchases[0]
      .amounts
  ).toEqual([null])
  doc.recipeEntries.b.ingredients[0].quantity.unit = 'ml'
  expect(reconstructTrip(doc).purchases[0].amounts).toEqual([
    cups(1.5),
    { amount: 0.5, unit: 'ml' },
  ])
})
it('v4 groups frozen extras, honors visibility and keeps independent and removed items distinct', () => {
  const doc = trip(4)
  const extra = doc.manualItems[0]
  const result = reconstructTrip({
    ...doc,
    tripVisibility: { milk: 'items' },
    acknowledgements: { milk: { basis: { comparisonVersion: 1 } } },
    manualItems: [
      extra,
      { ...extra, id: 'old', identity: { ...extra.identity, meaning: 'legacyIndependent' } },
      { ...extra, id: 'gone', identity: { ...extra.identity, removed: true } },
    ],
  })
  expect(result.purchases).toMatchObject([
    {
      ref: 'derived:["purchase","milk"]',
      checked: 'review',
      amounts: [{ amount: '3', unit: 'cup' }],
      parts: [
        { location: 'items' },
        { location: 'items' },
        { manual: 'extra', previousChecked: true },
      ],
    },
    { ref: 'derived:["purchase","cream"]', checked: false },
    { ref: 'manual:old', checked: false },
  ])
  expect(result.purchases).toHaveLength(3)
})
it('refuses ambiguous corrections, missing identities and invalid quantities', () => {
  const doc = trip(4)
  expect(() =>
    reconstructTrip({ ...doc, itemOverrides: { 'milk-cup': { quantity: null } } })
  ).toThrow()
  expect(() =>
    reconstructTrip({ ...doc, manualItems: [{ ...doc.manualItems[0], identity: null }] })
  ).toThrow()
  doc.manualItems[0].quantity.amount = -1
  expect(() => reconstructTrip(doc)).toThrow()
})
it.each([1, 2, 3, 4])(
  'v%i prioritizes stock, keeps manual extras and honors one-trip overrides',
  (v) => {
    const doc = { ...trip(v), preferences: { excludedIngredientKeys: ['milk', 'cream'] } }
    const prior = structuredClone(doc)
    const saved = reconstructTrip(doc, undefined, ['Milk, chilled'])
    expect(saved.purchases[0].parts[0]).toMatchObject({ location: 'already_have', reason: 'stock' })
    expect(saved.purchases[1].location).toBe('excluded')
    if (v === 4) {
      expect(saved.purchases[0].location).toBe('items')
      expect(saved.purchases[0].amounts).toEqual([cups(1)])
    } else expect(saved.purchases[2].location).toBe('items')
    const buy = {
      ...doc,
      itemOverrides: { 'milk-cup': { bucket: 'items' } },
      tripVisibility: { milk: 'items' },
    }
    expect(reconstructTrip(buy, undefined, ['milk']).purchases[0].parts[0].location).toBe('items')
    expect(doc).toEqual(prior)
  }
)
it('keeps family controls independent and treats an alternative as stock', () => {
  const doc = trip(4)
  const items = [
    'sea salt',
    'black pepper',
    'red pepper',
    'basmati rice',
    'dried oregano',
    'butter',
  ].map((purchaseKey) => ({
    purchaseKey,
    aggregateKey: purchaseKey,
    displayName: purchaseKey,
    quantity: null,
    pantryMatchKeys: purchaseKey === 'butter' ? ['oil'] : [],
  }))
  const saved = reconstructTrip(
    {
      ...doc,
      manualItems: [],
      preferences: {
        excludeSaltVariants: true,
        excludeBlackPepperVariants: false,
        excludedIngredientKeys: ['oregano'],
      },
      recipeEntries: { a: { ...doc.recipeEntries.a, ingredients: items } },
    },
    undefined,
    ['rice', 'oil']
  )
  expect(saved.purchases.map((p) => p.location)).toEqual([
    'excluded',
    'items',
    'items',
    'already_have',
    'excluded',
    'already_have',
  ])
})
it('compares acknowledged quantities only against buyable requirements with matching material and units', () => {
  const doc = trip(4)
  const entries = Object.fromEntries(
    Object.entries(doc.recipeEntries).map(([id, entry]) => [
      id,
      {
        ...entry,
        sourceEvidence: { occurrences: entry.ingredients.map(() => ({ raw: { item: 'milk' } })) },
      },
    ])
  )
  const part = {
    purchaseKey: 'milk',
    materialKey: 'milk',
    kind: 'scalar',
    unit: 'cup',
    amount: { numerator: '6', denominator: '2' },
  }
  function check(p: unknown, pantry: string[] = [], version = 2) {
    return reconstructTrip(
      {
        ...doc,
        recipeEntries: entries,
        acknowledgements: { milk: { basis: { comparisonVersion: version, parts: [p] } } },
      },
      undefined,
      pantry
    ).purchases[0].checked
  }
  expect(check(part)).toBe(true)
  expect(check({ ...part, unit: 'tsp', amount: { numerator: '144', denominator: '1' } })).toBe(true)
  expect(check({ ...part, unit: 'tsp', amount: { numerator: '143', denominator: '1' } })).toBe(false)
  const less = { ...part, amount: { numerator: '5', denominator: '2' } }
  expect(check(less)).toBe(false)
  expect(check(less, ['milk'])).toBe(true)
  expect(check({ ...part, unit: 'oz' })).toBe('review')
  expect(check({ ...part, materialKey: 'other' })).toBe('review')
  expect(check(part, [], 1)).toBe('review')
  expect(() => check({ ...part, amount: { numerator: '1', denominator: '0' } })).toThrow()
})
it('matches V1 purchase references, saved aisle order and checked manual reminders', () => {
  const keys = ['toast', 'beans', 'rice "wild"']
  const document = {
    ...trip(4),
    recipeEntries: {},
    preferences: {
      categoryOrder: ['pantry', 'bakery'],
      ingredientOrderByCategory: { bakery: ['toast'], pantry: [keys[2], 'beans'] },
    },
    manualItems: keys.map((key) => ({
      id: key, displayName: key, bucket: 'items', checked: false, quantity: null,
      identity: { purchaseKey: key, meaning: 'reminder' },
    })),
    acknowledgements: {
      beans: { basis: { comparisonVersion: 2, parts: [
        { purchaseKey: 'beans', materialKey: 'beans', kind: 'token', token: 'unspecified', unit: '' },
      ] } },
    },
  }
  const { purchases } = reconstructTrip(document)
  expect(purchases.map((p) => p.ref)).toEqual(
    [keys[2], 'beans', 'toast'].map((key) => 'derived:' + JSON.stringify(['purchase', key]))
  )
  expect(purchases.map((p) => p.checked)).toEqual([false, true, false])
  document.acknowledgements.beans.basis.parts[0].token = 'some'
  expect(reconstructTrip(document).purchases[1].checked).toBe('review')
})
