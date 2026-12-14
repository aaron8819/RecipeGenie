import { expect, it } from 'vitest'
import { draftFor, parseDraft } from './draft'
import { recipePayload } from './payload'
import { mapRecipe } from './row'
const d = {
  ...draftFor(),
  name: 'Toast',
  ingredients: '½ cup milk\n## Topping\n1–2 tsp honey or syrup',
  method: 'Stir.\nServe.',
  notes: 'Warm.',
}
const r = parseDraft(d)
const row = recipePayload(d, undefined, r)
const saved = mapRecipe({ ...row, recipe_uuid: r.id, favorite: true }, true)
it('round trips grouped ingredients, alternatives and exact amounts', () => {
  expect(draftFor(saved)).toEqual(d)
  expect(saved.ingredients[1].items[0].measure).toMatchObject({ amount: '1/1', end: '2/1' })
})
it('edits only intended sections and keeps favorite outside the editor', () => {
  const draft = { ...d, name: 'Honey toast' }
  const patch = recipePayload(draft, saved, parseDraft(draft, saved))
  expect(patch).not.toHaveProperty('ingredient_sections')
  expect(patch).not.toHaveProperty('favorite')
  const expanded = { ...draft, ingredients: d.ingredients + '\n1 banana' }
  const next = recipePayload(expanded, saved, parseDraft(expanded, saved))
  expect(next.ingredient_sections?.[0]).toEqual(row.ingredient_sections?.[0])
  expect(next.ingredient_sections?.[1].ingredients[0]).toEqual(
    row.ingredient_sections?.[1].ingredients[0]
  )
})
it('prevents dropping unsupported recipe fields on save', () => {
  for (const extra of [
    { description: 'Test' },
    { source: 'https://example.test' },
    { ingredients: '1 (14 oz) can beans' },
  ]) {
    const draft = { ...d, ...extra }
    expect(() => recipePayload(draft, undefined, parseDraft(draft))).toThrow()
  }
})
