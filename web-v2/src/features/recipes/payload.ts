import { rationalAmount } from '../../domain/quantities/quantity'
import { draftFor, type Draft } from './draft'
import type { Ingredient, Recipe } from './model'

function encode(i: Ingredient) {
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
  if (r.kind !== 'servings' || r.source || r.description)
    throw Error('This kitchen supports servings, with links and descriptions in Kitchen notes.')
  return {
    name: r.name,
    category: r.category,
    servings: r.yield,
    total_time_minutes: r.minutes,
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
