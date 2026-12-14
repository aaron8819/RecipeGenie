import { it, expect } from 'vitest'
import { recipes } from '../../fixtures/recipes'
import { draftFor, parseDraft, exportText, importText } from './draft'
import { readBook } from './book'
it('preserves structured measures and recipe identity across metadata edits', () => {
  for (const r of recipes) {
    const next = parseDraft({ ...draftFor(r), name: 'Updated' }, r)
    expect(next).toMatchObject({
      id: r.id,
      revision: r.revision,
      method: r.method,
      ingredients: r.ingredients,
      notes: r.notes,
      favorite: r.favorite,
    })
  }
})
it('imports ranges, packages, alternatives, labeled groups and numbered steps', () => {
  const draft = importText(
    'Beans\nServings: 3\nTime: 1 hr 15 min\nIngredients\n## Base\n1 (14 oz) can beans\n1–2 cups stock or water\nInstructions\n1. Stir.',
    draftFor()
  )
  const r = parseDraft(draft)
  expect(r).toMatchObject({
    yield: 3,
    minutes: 75,
    ingredients: [
      {
        label: 'Base',
        items: [
          { measure: { packageSize: '14 oz' } },
          { name: 'stock', alternatives: ['water'], measure: { amount: '1', end: '2' } },
        ],
      },
    ],
    method: [{ steps: ['Stir.'] }],
  })
  expect(importText(exportText(r), draftFor())).toEqual(draftFor(r))
})
it('does not convert corrupt data to an empty kitchen or silently accept invalid inputs', () => {
  expect(() => readBook('{"saved":[]}')).toThrow()
  expect(() => importText('https://example.org', draftFor())).toThrow()
  for (const ingredients of ['', '1/0 cup water', '## Filling'])
    expect(() => parseDraft({ ...draftFor(recipes[0]), ingredients })).toThrow()
})
