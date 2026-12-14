import { it, expect } from 'vitest'
import { formatMeasure } from '../../domain/quantities/quantity'
import { accountWeek } from './compatibility'
import { mapRecipe } from './row'
import { readInventory } from '../shopping/inventory'

const a = 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa'
const b = 'bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb'
const c = 'cccccccc-cccc-4000-8000-cccccccccccc'
const one = { numerator: '1', denominator: '1' }
const half = { ...one, denominator: '2' }
const range = {
  version: 1,
  kind: 'range',
  source: 'authored',
  authored: '½–1',
  start: half,
  end: one,
  startLexeme: '½',
  endLexeme: '1',
  separator: '–',
}
const pack = {
  version: 1,
  type: 'can',
  authoredType: 'can',
  count: range,
  size: { value: { ...one, numerator: '14' }, lexeme: '14', unit: 'oz', authoredUnit: 'oz' },
}

function measure(fields: Record<string, unknown>) {
  const recipe = mapRecipe(
    {
      recipe_uuid: a,
      name: 'Stew',
      category: 'Dinner',
      servings: 4,
      favorite: null,
      total_time_minutes: null,
      notes: [],
      instruction_sections: [{ label: null, steps: ['Mix'] }],
      ingredient_sections: [
        { label: null, ingredients: [{ item: 'Beans', unit: 'cup', ...fields }] },
      ],
    },
    true
  )
  return recipe.ingredients[0].items[0].measure
}
it.each([
  ['1 1/2', '3 cups'],
  ['1½', '3 cups'],
  ['¾', '1½ cups'],
  ['1/3', '⅔ cup'],
  ['1.5', '3 cups'],
])('keeps legacy %s at original yield and doubles precisely', (amount, expected) => {
  const m = measure({ amount })
  expect(formatMeasure(m, 4, 4)).toContain(amount)
  expect(formatMeasure(m, 4, 8)).toBe(expected)
})
it.each(['1/0', '1-2', '1/2 or more', 'a handful', '0', '2/3/4'])(
  'leaves ambiguous %s visible without guessing a scale',
  (amount) => {
    const m = measure({ amount })
    expect(formatMeasure(m, 4, 4)).toContain(amount)
    expect(() => formatMeasure(m, 4, 8)).toThrow()
  }
)
it('keeps qualitative wording when a legacy amount is also present', () => {
  expect(
    formatMeasure(
      measure({
        amount: 'to taste',
        unit: '',
        quantityV1: { version: 1, kind: 'qualitative', authored: 'to taste', source: 'authored' },
      }),
      4,
      8
    )
  ).toBe('to taste')
})
it('scales the count range without resizing cans', () => {
  expect(formatMeasure(measure({ unit: 'can', packageV1: pack }), 4, 8)).toBe('1–2 (14 oz) cans')
})
it.each([
  ['2024-02-26', '2024-02-29'],
  ['2025-12-29', '2026-01-01'],
  ['2026-03-06', '2026-03-09'],
  ['2026-10-30', '2026-11-02'],
])('anchors a saved week to %s', (week_date, date) => {
  const week = accountWeek({
    week_date,
    recipe_uuids: [a, b, c],
    made_recipe_uuids: [b],
    day_assignment_recipe_uuids: { [a]: 3, [b]: 3 },
    scale: 1.5,
  })
  expect(week.plan).toEqual({
    [date]: { recipe: a, cooked: false },
    [date + '~1']: { recipe: b, cooked: true },
  })
  expect(week.unassigned).toEqual([{ recipe: c, cooked: false }])
  expect(week.scale).toBe(1.5)
})

async function inventory(schemaVersion: number, exactPackageV1: unknown) {
  const document = {
    schemaVersion,
    preferences: {},
    order: [],
    recipeEntries: {},
    itemOverrides: {},
    manualItems: [
      {
        id: 'm',
        displayName: 'Beans',
        quantity: { unit: 'can', amount: null, exactPackageV1 },
        bucket: 'items',
        checked: false,
        identity: { meaning: 'legacyIndependent', purchaseKey: 'beans' },
      },
    ],
  }
  const rows = [{ user_id: a, document }]
  const stock = Array.from({ length: 401 }, (_, i) => ({
    user_id: a,
    id: String(i),
    item: 'Staple ' + i,
  }))
  return readInventory(a, async (path) => {
    const url = new URL(path, 'http://localhost')
    const offset = Number(url.searchParams.get('offset'))
    const limit = Number(url.searchParams.get('limit'))
    return Response.json(
      path.includes('shopping_list') ? rows : stock.slice(offset, offset + limit)
    )
  })
}
it.each([1, 2, 3, 4])('reads v%i amounts and every pantry page', async (version) => {
  const result = await inventory(version, pack)
  expect(result.warning).toBe('')
  expect(result.items).toMatchObject([{ name: 'Beans', amount: '½–1 (14 oz) can' }])
  expect(new Set(result.pantry).size).toBe(401)
})
it('flags an unknown package format without dropping the item', async () => {
  expect((await inventory(3, { ...pack, version: 2 })).items).toMatchObject([
    { name: 'Beans', amount: 'Check saved amount' },
  ])
})
it('preserves the pantry when a future trip cannot be read', async () => {
  const result = await inventory(5, pack)
  expect(result.warning).toBeTruthy()
  expect(result.items).toEqual([])
  expect(result.pantry).toHaveLength(401)
})
