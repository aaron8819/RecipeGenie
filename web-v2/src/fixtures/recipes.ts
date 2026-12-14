import type { Recipe, Ingredient } from '../features/recipes/model'
function item(name: string, amount: string, unit?: string): Ingredient {
  return { name, measure: { amount, unit } }
}
const oil = item('Olive oil', '2', 'tbsp')
const salt = item('Sea salt', '½', 'tsp')
const lemon = item('Lemon juice', '2', 'tbsp')
const garlic = item('Garlic, minced', '2', 'clove')
const pepper = { name: 'Black pepper', measure: { wording: 'To taste' } }
function dinner(
  photo: number | null,
  name: string,
  category: string,
  tags: string[],
  minutes: number | null,
  description: string,
  items: Ingredient[],
  steps: string[]
): Recipe {
  const n = photo ?? 9
  return {
    id: '00000000-0000-4000-8000-' + String(n + 1).padStart(12, '0'),
    revision: '1',
    name,
    category,
    tags,
    minutes,
    photo,
    description,
    yield: 4,
    kind: 'servings',
    favorite: [0, 2, 3, 6].includes(n),
    lastMade: n < 8 ? '2026-05-1' + (8 - n) : null,
    timesMade: [5, 2, 8, 4, 9, 1, 3, 2, 0, 0][n],
    notes: [],
    ingredients: [{ label: null, items }],
    method: [{ label: null, steps }],
  }
}
const salmon = dinner(
  3,
  'Lemon Herb Salmon',
  'Seafood',
  ['Quick', 'One pan'],
  25,
  'Roasted salmon and crisp asparagus finished with a bright lemon and dill dressing.',
  [item('Salmon fillets', '4'), item('Asparagus, trimmed', '1', 'lb'), oil, salt],
  [
    'Heat the oven to 425°F. Toss the asparagus with olive oil and salt on a rimmed sheet pan.',
    'Nestle the salmon among the spears. Roast until the center reaches 145°F, about 12–15 minutes.',
  ]
)
salmon.ingredients[0].label = 'Sheet pan'
salmon.ingredients.push({
  label: 'Lemon dressing',
  items: [
    lemon,
    oil,
    { ...item('Fresh dill, chopped', '2', 'tbsp'), alternatives: ['Fresh parsley', 'Chives'] },
    salt,
    pepper,
  ],
})
salmon.method[0].label = 'Roast the salmon'
salmon.method.push({
  label: 'Finish',
  steps: ['Whisk together the dressing ingredients. Spoon over the warm salmon and asparagus.'],
})
salmon.notes = [
  'Save a little lemon zest for the table.',
  'Add thin asparagus halfway through roasting.',
]
const beans = {
  name: 'Chickpeas, drained',
  measure: { amount: '1', unit: 'can', packageSize: '15 oz' },
}
export const recipes: Recipe[] = [
  dinner(
    0,
    'Creamy Tuscan Chicken',
    'Chicken',
    ['One pan'],
    35,
    'Golden chicken in a silky garlic cream sauce with sun-dried tomatoes and baby spinach.',
    [
      item('Thin chicken cutlets', '4'),
      oil,
      salt,
      garlic,
      item('Sun-dried tomatoes, sliced', '½', 'cup'),
      item('Heavy cream', '1', 'cup'),
      item('Baby spinach', '3', 'cup'),
    ],
    [
      'Season the chicken with salt. Heat oil in a skillet over medium heat and brown the cutlets on both sides.',
      'Stir in garlic and tomatoes for a minute. Pour in cream and simmer until the chicken reaches 165°F.',
      'Fold in spinach until wilted. Spoon the sauce over the sliced chicken.',
    ]
  ),
  dinner(
    1,
    'Basil Pesto Pasta',
    'Pasta',
    ['Quick', 'Vegetarian'],
    20,
    'Fragrant basil, lemon and Parmesan cling to every twist of pasta.',
    [
      item('Pasta', '12', 'oz'),
      item('Basil pesto', '½', 'cup'),
      lemon,
      item('Grated Parmesan', '¼', 'cup'),
    ],
    [
      'Boil pasta until al dente. Save a mug of cooking water before draining.',
      'Off heat, toss with pesto, lemon and enough pasta water to coat. Finish with Parmesan.',
    ]
  ),
  dinner(
    2,
    'Lime Shrimp Tacos',
    'Seafood',
    ['Quick'],
    20,
    'Seared shrimp with lime and crunchy cabbage in warm tortillas.',
    [
      item('Peeled shrimp', '1', 'lb'),
      oil,
      salt,
      item('Lime juice', '2', 'tbsp'),
      item('Shredded cabbage', '2', 'cup'),
      item('Corn tortillas', '8'),
    ],
    [
      'Season shrimp with salt. Sear in hot oil until opaque throughout.',
      'Toss cabbage with lime juice. Warm tortillas in a dry skillet and divide shrimp and slaw among them.',
    ]
  ),
  salmon,
  dinner(
    4,
    'Greek Chickpea Salad',
    'Salads',
    ['Quick', 'Vegetarian'],
    15,
    'Cucumber, feta and chickpeas tossed in lemon vinaigrette.',
    [
      beans,
      item('Diced cucumber', '1', 'cup'),
      item('Cherry tomatoes, halved', '1', 'cup'),
      item('Crumbled feta', '½', 'cup'),
      oil,
      lemon,
      pepper,
    ],
    [
      'Whisk oil, lemon and pepper in a large bowl.',
      'Add vegetables and chickpeas. Toss well and crumble feta over the top.',
    ]
  ),
  dinner(
    5,
    'Mushroom Risotto',
    'Rice',
    ['Vegetarian'],
    45,
    'An unhurried supper with golden mushrooms and tender Arborio rice.',
    [
      oil,
      item('Sliced mushrooms', '12', 'oz'),
      garlic,
      item('Arborio rice', '1', 'cup'),
      { name: 'Hot vegetable stock', measure: { amount: '3', end: '4', unit: 'cup' } },
      salt,
    ],
    [
      'Brown mushrooms in the oil and set aside. Toast rice and garlic in the same pan for a minute.',
      'Add hot stock a ladle at a time, stirring until absorbed between additions. Cook until creamy and tender, about 20 minutes. Fold in mushrooms and season.',
    ]
  ),
  dinner(
    6,
    'Tomato Basil Soup',
    'Soup',
    ['One pan', 'Vegetarian'],
    35,
    'A smooth tomato soup with fresh basil and garlic.',
    [
      oil,
      garlic,
      { name: 'Crushed tomatoes', measure: { amount: '2', unit: 'can', packageSize: '14 oz' } },
      item('Vegetable stock', '1', 'cup'),
      item('Basil leaves', '¼', 'cup'),
      salt,
    ],
    [
      'Soften garlic in oil over low heat. Add tomatoes, stock and salt. Simmer for 25 minutes.',
      'Add basil and purée with an immersion blender off the heat.',
    ]
  ),
  dinner(
    7,
    'Sesame Tofu Bowls',
    'Rice',
    ['Quick', 'Vegetarian'],
    30,
    'Crispy tofu over rice with a glossy sesame glaze.',
    [
      item('Firm tofu, cubed', '14', 'oz'),
      oil,
      item('Soy sauce', '2', 'tbsp'),
      item('Sesame seeds', '1', 'tbsp'),
      item('Cooked rice', '3', 'cup'),
      item('Cilantro (optional)', '2', 'tbsp'),
    ],
    [
      'Pat tofu dry and fry in hot oil until golden on each side.',
      'Toss with soy sauce and sesame seeds. Serve over warm rice.',
    ]
  ),
  {
    ...dinner(
      8,
      'Spinach Ricotta Flatbread',
      'Bread',
      ['Vegetarian', 'Quick'],
      18,
      'A crisp flatbread with pockets of creamy ricotta.',
      [
        item('Flatbread', '1'),
        item('Ricotta', '½', 'cup'),
        item('Baby spinach', '1', 'cup'),
        oil,
        pepper,
      ],
      [
        'Heat oven to 425°F. Top flatbread with ricotta, spinach, oil and pepper.',
        'Bake until crisp, about 10 minutes. Cut into six pieces.',
      ]
    ),
    yield: 6,
    kind: 'pieces',
  },
  dinner(
    null,
    'Lemony Chickpea Soup',
    'Soup',
    ['Vegetarian', 'One pan'],
    null,
    'A brothy pantry supper with a squeeze of lemon.',
    [beans, oil, garlic, item('Vegetable stock', '4', 'cup'), lemon, pepper],
    [
      'Soften garlic in olive oil. Add stock and chickpeas and simmer until tender.',
      'Mash a few chickpeas to thicken the soup. Finish with lemon juice and pepper.',
    ]
  ),
]
