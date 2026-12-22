import { expect, it } from 'vitest'
import { readInventory } from './inventory'

it('keeps the unit and uses the saved scaled value for exact shopping quantities', async () => {
  const quantity = {
    amount: 2,
    unit: 'cup',
    exactQuantityV1: {
      version: 1,
      kind: 'exact',
      authored: '1',
      value: { numerator: '2', denominator: '1' },
    },
  }
  const document = {
    schemaVersion: 3,
    preferences: {},
    order: [],
    itemOverrides: {},
    recipeEntries: {},
    manualItems: [{ id: 'm', displayName: 'Milk', quantity, bucket: 'items', checked: true }],
  }
  const result = await readInventory('owner', async (path) =>
    Response.json(path.includes('shopping_list') ? [{ user_id: 'owner', document }] : [])
  )
  expect(result.items).toMatchObject([{ amount: '2 cups' }])
})
