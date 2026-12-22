import { it, expect } from 'vitest'
import { inspectKitchen, tables, meals, accountWeek } from './compatibility'
import { tripInventory } from '../shopping/saved-trip'
import { mapRecipe } from './row'
import { scaleAll } from '../../domain/quantities/quantity'
const a = 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa',
  b = 'bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb',
  c = 'cccccccc-cccc-4000-8000-cccccccccccc'
const half = { numerator: '1', denominator: '2' }
const recipe = {
  user_id: a,
  recipe_uuid: a,
  name: 'Private dinner',
  category: 'Soup',
  servings: 4,
  favorite: false,
  total_time_minutes: null,
  notes: ['Private note'],
  instruction_sections: [{ label: null, steps: ['Stir'] }],
  ingredient_sections: [
    {
      label: 'Soup',
      ingredients: [
        {
          item: 'Stock',
          unit: 'cup',
          quantityV1: {
            version: 1,
            kind: 'range',
            authored: '½–1',
            start: half,
            end: { numerator: '1', denominator: '1' },
          },
        },
        {
          item: 'Beans',
          unit: 'can',
          packageV1: {
            version: 1,
            type: 'can',
            size: { lexeme: '14', unit: 'oz' },
            count: { version: 1, kind: 'exact', authored: '½', value: half },
          },
        },
        { item: 'Basil', unit: '', amount: 'a handful', alternatives: ['Mint'] },
      ],
    },
  ],
}
const week = {
  user_id: a,
  week_date: '2026-12-06',
  recipe_uuids: [a, b, c],
  made_recipe_uuids: [b],
  day_assignment_recipe_uuids: { [a]: 2, [b]: 2 },
  scale: 2,
}
const doc = {
  schemaVersion: 4,
  manualItems: [],
  recipeEntries: {},
  itemOverrides: {},
  preferences: {},
}
const shopping = {
  user_id: a,
  trip_id: c,
  trip_revision: 2,
  content_epoch: 0,
  content_revision: 6,
  document: doc,
}
const kitchen: Record<string, unknown[]> = {
  recipes: [recipe, { ...recipe, recipe_uuid: b, servings: 101 }],
  recipe_history: [a, a, null, c].map((recipe_uuid, id) => ({
    recipe_uuid,
    id,
    user_id: a,
    date_made: '2026-12-08T18:00:00Z',
  })),
  weekly_plans: [week],
  plan_templates: [{ user_id: a, id: b, recipe_uuids: [a], day_assignment_recipe_uuids: {} }],
  pantry_items: [{ user_id: a, id: b, item: 'Private staple' }],
  user_config: [{ user_id: a, week_start_day: 0 }],
  shopping_list: [shopping],
}
function inspect(data = kitchen) {
  return inspectKitchen(a, async (path) => {
    const url = new URL(path, 'http://localhost')
    const table = url.pathname.split('/').at(-1)!
    const offset = Number(url.searchParams.get('offset'))
    return data[table].slice(offset, offset + 1)
  })
}
it('preserves every assignment and counts unlinked events across short pages without exposing content', async () => {
  const before = JSON.stringify(kitchen)
  expect(meals(week)).toEqual([
    { id: a, day: 2, cooked: false },
    { id: b, day: 2, cooked: true },
    { id: c, day: null, cooked: false },
  ])
  const result = await inspect()
  expect(result).toEqual({
    recipes: 2,
    unreadable: 1,
    fixed: 1,
    events: 4,
    unlinked: 2,
    weeks: 1,
    meals: 3,
    cooked: 1,
    unassigned: 1,
    multiMealWeeks: 1,
    scaledWeeks: 1,
    differentWeekStarts: 0,
    templates: 1,
    missingReferences: 1,
    pantry: 1,
    weekStart: 0,
    shopping: 'v4-needs-validation',
  })
  expect(JSON.stringify(kitchen)).toBe(before)
})
it('reads ranges and packages while refusing to invent a scale for unparsed quantities', () => {
  const items = mapRecipe(recipe, true).ingredients[0].items
  expect(
    scaleAll(
      items.slice(0, 2).map((i) => i.measure),
      4,
      8
    )
  ).toEqual(['1–2 cups', '1 (14 oz) can'])
  expect(items[2].alternatives).toEqual(['Mint'])
  expect(() => scaleAll([items[2].measure], 4, 8)).toThrow()
})
it.each(tables)('rejects a foreign row on a later page of %s', async (table) => {
  await expect(
    inspect({ ...kitchen, [table]: [...kitchen[table], { user_id: b }] })
  ).rejects.toThrow('Foreign owner')
})
it('rejects ambiguous memberships and orphan assignments', () => {
  for (const ids of [[a, a], [a]]) expect(() => meals({ ...week, recipe_uuids: ids })).toThrow()
  expect(() => meals({ ...week, day_assignment_recipe_uuids: { [a]: 7 } })).toThrow()
})
it('keeps missing, malformed, future and recognized envelopes distinct', async () => {
  expect((await inspect({ ...kitchen, shopping_list: [] })).shopping).toBe('missing')
  for (const version of [1, 2, 3, 4, 5]) {
    const document = { ...doc, order: [], schemaVersion: version }
    expect(
      (await inspect({ ...kitchen, shopping_list: [{ ...shopping, document }] })).shopping
    ).toBe(version === 5 ? 'unsupported' : 'v' + version + '-needs-validation')
  }
  for (const document of [null, {}, { schemaVersion: 4 }])
    expect(
      (await inspect({ ...kitchen, shopping_list: [{ ...shopping, document }] })).shopping
    ).toBe('malformed')
})
it('keeps saved dates across New Year and flags changed preferences without moving meals', async () => {
  const d = 'dddddddd-dddd-4000-8000-dddddddddddd'
  const row = {
    ...week,
    week_date: '2026-12-27',
    recipe_uuids: [a, b, c, d],
    day_assignment_recipe_uuids: { [a]: 2, [b]: 2, [d]: 5 },
  }
  const saved = accountWeek(row)
  expect(saved.plan).toEqual({
    '2026-12-29': { recipe: a, cooked: false },
    '2026-12-29~1': { recipe: b, cooked: true },
    '2027-01-01': { recipe: d, cooked: false },
  })
  expect(saved.unassigned).toEqual([{ recipe: c, cooked: false }])
  expect(saved.scale).toBe(2)
  expect(
    await inspect({
      ...kitchen,
      weekly_plans: [row],
      user_config: [{ user_id: a, week_start_day: 1 }],
    })
  ).toMatchObject({ differentWeekStarts: 1, missingReferences: 2 })
})
it('rejects impossible dates and unusable scales', () => {
  expect(() => accountWeek({ ...week, week_date: '2026-02-29' })).toThrow()
  for (const scale of [0, -1, Infinity, '2'])
    expect(() => accountWeek({ ...week, scale })).toThrow()
})
it.each([1, 2, 3, 4])(
  'inspects v%i purchases without merging matching names or scaling a saved selection again',
  async (schemaVersion) => {
    const key = schemaVersion < 3 ? 'ingredientKey' : 'purchaseKey'
    const quantity = { amount: 2, unit: 'cup' }
    const source = {
      recipeId: a,
      selectedServings: 8,
      ingredients: [{ [key]: 'milk', aggregateKey: 'milk-cup', displayName: 'Milk', quantity }],
    }
    const manual = {
      id: b,
      ...(schemaVersion === 4
        ? { identity: { purchaseKey: 'milk', meaning: 'legacyIndependent' } }
        : {}),
      displayName: 'Milk',
      checked: true,
      bucket: 'items',
      categoryKey: 'dairy',
      quantity: null,
    }
    const document = {
      ...doc,
      schemaVersion,
      ...(schemaVersion === 1 ? { order: [] } : {}),
      recipeEntries: { [a]: source },
      manualItems: [manual],
      itemOverrides: {
        'milk-cup':
          schemaVersion === 4
            ? { checked: false }
            : { quantity: { amount: 3, unit: 'cup' }, checked: false },
      },
    }
    const before = structuredClone(document)
    const inventory = tripInventory(document)
    expect(inventory.sources).toEqual([
      { id: a, servings: 8, ingredients: [{ key: 'milk', aggregate: 'milk-cup', quantity }] },
    ])
    expect(inventory.manual).toEqual([manual])
    expect(inventory.overrides).toEqual(before.itemOverrides)
    const status = async (value: unknown) =>
      (await inspect({ ...kitchen, shopping_list: [{ ...shopping, document: value }] })).shopping
    expect(await status(document)).toBe('v' + schemaVersion + '-needs-validation')
    expect(await status({ ...document, manualItems: [manual, manual] })).toBe('malformed')
    expect(await status({ ...document, recipeEntries: { [b]: source } })).toBe('malformed')
    expect(
      await status({ ...document, recipeEntries: { [a]: { ...source, ingredients: [{}] } } })
    ).toBe('malformed')
    expect(document).toEqual(before)
  }
)
it('ignores stale V1 assignments when viewing but refuses a lossy rewrite', () => {
  const legacy = { ...week, recipe_uuids: [b] }
  expect(meals(legacy)).toEqual([{ id: b, day: 2, cooked: true }])
  expect(() => meals(legacy, true)).toThrow('Invalid membership')
})
