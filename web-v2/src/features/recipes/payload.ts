import { rationalAmount } from '../../domain/quantities/quantity'
import { draftFor, type Draft } from './draft'
import type { Ingredient, Recipe } from './model'

function encode(i: Ingredient) {
  // The server re-reads original ingredients before parsing the submitted draft.
  if (i.stored) return i.stored
  const base = { item: i.name, alternatives: i.alternatives }
  const m = i.measure
  if ('wording' in m) return { ...base, unit: '', amount: m.wording || null }
  if (m.packageSize || m.qualifier)
    throw Error('Keep package details in the ingredient name for this test kitchen.')
  const common = { version: 1, source: 'authored' }
  if (m.end) {
    const [startLexeme, endLexeme] = m.authored?.split(/\s*[-–—]\s*/) ?? [m.amount, m.end]
    const authored = startLexeme + '–' + endLexeme
    return {
      ...base,
      unit: m.unit ?? '',
      amount: authored,
      quantityV1: {
        ...common,
        kind: 'range',
        authored,
        startLexeme,
        endLexeme,
        separator: '–',
        start: rationalAmount(m.amount),
        end: rationalAmount(m.end),
      },
    }
  }
  const lexeme = m.authored ?? m.amount
  return {
    ...base,
    unit: m.unit ?? '',
    amount: lexeme,
    quantityV1: {
      ...common,
      kind: 'exact',
      authored: lexeme,
      lexeme,
      value: rationalAmount(m.amount),
    },
  }
}
export function recipePayload(draft: Draft, original: Recipe | undefined, r: Recipe) {
  const before = draftFor(original)
  if (original?.authoredYield) {
    // V1 authored yield can differ from the legacy servings projection.
    if (r.kind !== original.kind || r.yield !== original.yield || r.description !== original.description)
      throw Error('Edit this recipe’s original yield in the original kitchen.')
  } else if (r.kind !== 'servings' || r.description)
    throw Error('Use servings and put descriptions in Kitchen notes.')
  if (r.source)
    throw Error('This kitchen supports servings, with links and descriptions in Kitchen notes.')
  return {
    ...(original && draft.name === before.name ? {} : { name: r.name }),
    ...(original && draft.category === before.category ? {} : { category: r.category }),
    ...(original && r.yield === original.yield ? {} : { servings: r.yield }),
    ...(original && draft.minutes === before.minutes ? {} : { total_time_minutes: r.minutes }),
    ...(original && draft.tags === before.tags ? {} : { tags: r.tags }),
    ...(original && draft.notes === before.notes ? {} : { notes: r.notes }),
    ...(original && draft.method === before.method ? {} : { instruction_sections: r.method }),
    ...(original && draft.ingredients === before.ingredients
      ? {}
      : {
          ingredient_sections: r.ingredients.map((g) => ({
            label: g.label,
            ingredients: g.items.map(encode),
          })),
        }),
  }
}
