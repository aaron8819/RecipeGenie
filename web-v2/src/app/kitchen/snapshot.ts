import { mapRecipe } from '@/features/recipes/row'
import { accountWeek } from '@/features/recipes/compatibility'
import { reconstructTrip } from '@/features/shopping/saved-trip'
import { calendar, groupMeals, midnight } from '@/features/journal/calendar'
import { dateKey, dayOf, toLocalNoonISOString } from '@/lib/planner-utils'

type Line = [string, number, string]
function dish(
  photo: number,
  name: string,
  category: string,
  minutes: number,
  lines: Line[],
  steps: string[]
) {
  const row = {
    recipe_uuid: 'abc00000-0000-4000-8000-' + String(photo + 1).padStart(12, '0'),
    name,
    category,
    servings: 4,
    total_time_minutes: minutes,
    favorite: photo === 3,
    notes: [],
    ingredient_sections: [
      {
        label: null,
        ingredients: lines.map(([item, n, unit]) => ({ item, amount: String(n), unit })),
      },
    ],
    instruction_sections: [{ label: null, steps }],
  }
  return { ...mapRecipe(row, true), photo }
}
const salmon = dish(
  3,
  'Lemon Herb Salmon',
  'Seafood',
  25,
  [
    ['Salmon fillets', 4, ''],
    ['Asparagus', 1, 'lb'],
    ['Olive oil', 2, 'tbsp'],
    ['Lemon juice', 2, 'tbsp'],
    ['Fresh dill', 1, 'tbsp'],
    ['Sea salt', 0.5, 'tsp'],
  ],
  [
    'Toss asparagus with half the oil. Arrange alongside salmon on a sheet pan.',
    'Mix remaining oil with lemon, dill and salt. Spoon over the fish and roast at 425°F until the center reaches 145°F.',
  ]
)
const salad = dish(
  4,
  'Greek Chickpea Salad',
  'Salads',
  15,
  [
    ['Chickpeas', 2, 'cup'],
    ['Cucumber', 1, ''],
    ['Feta', 0.5, 'cup'],
    ['Olive oil', 2, 'tbsp'],
    ['Lemon juice', 2, 'tbsp'],
  ],
  [
    'Drain the chickpeas and dice the cucumber.',
    'Whisk lemon and oil, toss with the vegetables and crumble feta over the top.',
  ]
)
const pasta = dish(
  1,
  'Basil Pesto Pasta',
  'Pasta',
  20,
  [
    ['Pasta', 12, 'oz'],
    ['Basil pesto', 0.5, 'cup'],
    ['Parmesan', 2, 'tbsp'],
  ],
  [
    'Cook pasta until tender. Reserve some cooking water before draining.',
    'Toss with pesto and a splash of the reserved water. Finish with Parmesan.',
  ]
)
const soup = dish(
  6,
  'Tomato Basil Soup',
  'Soup',
  30,
  [
    ['Crushed tomatoes', 28, 'oz'],
    ['Vegetable stock', 2, 'cup'],
    ['Basil', 0.5, 'cup'],
  ],
  [
    'Simmer tomatoes and stock for 20 minutes.',
    'Stir in basil and blend with an immersion blender.',
  ]
)
const tofu = dish(
  7,
  'Sesame Tofu Bowls',
  'Vegetarian',
  30,
  [
    ['Firm tofu', 16, 'oz'],
    ['Cooked rice', 3, 'cup'],
    ['Sesame oil', 1, 'tbsp'],
    ['Soy sauce', 2, 'tbsp'],
  ],
  ['Pat tofu dry, cube and brown in sesame oil.', 'Toss with soy sauce and serve over warm rice.']
)
// A saved selection, independent of subsequent cookbook edits.
function selection(recipeId: string, lines: Line[]) {
  const ingredients = lines.map(([displayName, amount, unit]) => ({
    displayName,
    purchaseKey: displayName.toLowerCase(),
    aggregateKey: displayName.toLowerCase(),
    quantity: { amount, unit },
  }))
  return {
    recipeId,
    selectedServings: 4,
    ingredients,
    sourceEvidence: {
      history: 'captured',
      occurrences: ingredients.map((i) => ({ raw: { item: i.displayName } })),
    },
  }
}
const document = {
  schemaVersion: 4,
  preferences: { excludeSaltVariants: true },
  itemOverrides: {},
  recipeEntries: {
    [salmon.id]: selection(salmon.id, [
      ['Salmon fillets', 4, ''],
      ['Asparagus', 1, 'lb'],
      ['Olive oil', 2, 'tbsp'],
      ['Lemon juice', 2, 'tbsp'],
      ['Fresh dill', 1, 'tbsp'],
      ['Sea salt', 0.5, 'tsp'],
    ]),
    [salad.id]: selection(salad.id, [
      ['Chickpeas', 2, 'cup'],
      ['Cucumber', 1, ''],
      ['Feta', 0.5, 'cup'],
      ['Olive oil', 2, 'tbsp'],
      ['Lemon juice', 2, 'tbsp'],
    ]),
  },
  manualItems: [
    {
      id: 'oats',
      displayName: 'Rolled oats',
      bucket: 'items',
      checked: false,
      quantity: { amount: 1, unit: 'bag' },
      identity: { meaning: 'extra', purchaseKey: 'rolled oats' },
    },
  ],
  tripVisibility: { 'lemon juice': 'items' },
  acknowledgements: {
    asparagus: {
      basis: {
        comparisonVersion: 2,
        parts: [
          {
            purchaseKey: 'asparagus',
            materialKey: 'asparagus',
            unit: 'lb',
            kind: 'scalar',
            amount: { numerator: '1', denominator: '1' },
          },
        ],
      },
    },
  },
}
export function kitchen() {
  const today = dayOf('2027-01-01')
  const range = calendar(today, 0)
  const week = accountWeek({
    week_date: '2026-12-27',
    recipe_uuids: [soup.id, pasta.id, salmon.id, salad.id, tofu.id],
    day_assignment_recipe_uuids: { [soup.id]: 1, [pasta.id]: 3, [salmon.id]: 5, [salad.id]: 5 },
    made_recipe_uuids: [soup.id, pasta.id],
    scale: 1,
  })
  const days = Array.from({ length: 7 }, (_, i) => dateKey(midnight(week.start, i)))
  const events = [soup, pasta, salmon, tofu].map((dish, id) => ({
    id,
    recipe: dish.id,
    at: toLocalNoonISOString(midnight(today, [-4, -2, -9, -12][id])),
  }))
  const history = groupMeals(range, events)
    .reverse()
    .flatMap((w) => w.items)
  const recipes = [salmon, salad, soup, pasta, tofu]
  const pantry = ['Olive oil', 'Lemon juice', 'Chickpeas', 'Cooked rice']
  const trip = reconstructTrip(document, new Set(recipes.map((r) => r.id)), pantry)
  const purchases = trip.purchases.map((p) => ({
    ...p,
    status:
      p.location === 'already_have'
        ? 'In pantry'
        : p.location === 'excluded'
        ? 'Usually skip'
        : p.checked === true
        ? 'Purchased'
        : p.checked === 'review'
        ? 'Review'
        : 'To buy',
  }))
  return { today: dateKey(today), days, week, history, recipes, pantry, purchases }
}
