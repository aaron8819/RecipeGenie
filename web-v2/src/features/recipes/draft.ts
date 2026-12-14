import { formatMeasure } from '../../domain/quantities/quantity'
import { findRecipe } from './collection'
import type { Ingredient, Recipe } from './model'

const number = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d*\s*[¼½¾⅓⅔⅛⅜⅝⅞]|\d+(?:\.\d+)?)`
const amount = new RegExp(
  '^(' +
    number +
    ')(?:\\s*[-–]\\s*(' +
    number +
    '))?\\s+(?:\\(([^)]+)\\)\\s+)?(?:(cups?|tbsp|tsp|tablespoons?|teaspoons?|kg|g|ml|l|lbs?|oz|cans?|cloves?|slices?|bunches|bunch|pinch|sticks?|packages?)\\s+)?(.+)$',
  'i'
)
const units: Record<string, string> = {
  cups: 'cup',
  cans: 'can',
  cloves: 'clove',
  slices: 'slice',
  lbs: 'lb',
  tablespoons: 'tbsp',
  tablespoon: 'tbsp',
  teaspoons: 'tsp',
  teaspoon: 'tsp',
}
function ingredient(line: string): Ingredient {
  const [main, ...alternatives] = line.split(/\s+\bor\b\s+/i)
  const m = amount.exec(main)
  const unit = m?.[4]?.toLowerCase() ?? ''
  const wording = /^(as needed|to taste)\s+(.+)$/i.exec(main)
  return {
    name: m?.[5] ?? wording?.[2] ?? main,
    alternatives: alternatives.length ? alternatives : undefined,
    measure: m
      ? { amount: m[1], end: m[2], packageSize: m[3], unit: units[unit] ?? unit }
      : { wording: wording?.[1] ?? '', fixed: !wording && /^\d/.test(main) && !/^\d+%/.test(main) },
  }
}
function lineFor(i: Ingredient) {
  return [formatMeasure(i.measure, 1, 1), [i.name, ...(i.alternatives ?? [])].join(' or ')]
    .filter(Boolean)
    .join(' ')
}
function heading(label: string | null, index: number) {
  return label ? '## ' + label + '\n' : index ? '##\n' : ''
}
export function draftFor(r?: Recipe) {
  return {
    name: r?.name ?? '',
    category: r?.category ?? 'Dinner',
    tags: r?.tags.join(', ') ?? '',
    count: String(r?.yield ?? 4),
    kind: r?.kind ?? 'servings',
    minutes: String(r?.minutes ?? ''),
    source: r?.source ?? '',
    description: r?.description ?? '',
    ingredients:
      r?.ingredients
        .map((g, i) => heading(g.label, i) + g.items.map(lineFor).join('\n'))
        .join('\n') ?? '',
    method: r?.method.map((g, i) => heading(g.label, i) + g.steps.join('\n')).join('\n') ?? '',
    notes: r?.notes.join('\n') ?? '',
  }
}
export type Draft = ReturnType<typeof draftFor>
function lines(text: string) {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}
function groups(text: string) {
  const out: { label: string | null; rows: string[] }[] = []
  for (const line of lines(text)) {
    if (/^#{1,4}(?:\s|$)/.test(line) || line.endsWith(':')) {
      out.push({ label: line.replace(/^#+\s*|:$/g, '').trim() || null, rows: [] })
    } else {
      if (!out.length) out.push({ label: null, rows: [] })
      out[out.length - 1].rows.push(line.replace(/^[-*•]\s+/, ''))
    }
  }
  if (!out.length || out.some((g) => !g.rows.length))
    throw Error('Each section needs at least one line.')
  return out
}
export function parseDraft(d: Draft, r?: Recipe) {
  if (!d.name.trim() || !d.category.trim()) throw Error('Give your recipe a name and a category.')
  if (
    d.source.trim() &&
    (!URL.canParse(d.source.trim()) || !/^https?:\/\/[^\s]+$/i.test(d.source.trim()))
  )
    throw Error('Use an http or https source link.')
  if (!Number.isInteger(+d.count) || +d.count < 1 || +d.count > 100)
    throw Error('Choose a yield between 1 and 100.')
  if (d.minutes && (!Number.isInteger(+d.minutes) || +d.minutes < 1))
    throw Error('Enter total time in whole minutes.')
  const old = r?.ingredients.flatMap((g) => g.items) ?? []
  function parseLine(line: string) {
    // Match repeated lines in order. Identical wording can hide different V1 metadata.
    const index = old.findIndex((i) => lineFor(i) === line)
    return index < 0 ? ingredient(line) : old.splice(index, 1)[0]
  }
  const recipe: Recipe = {
    id: r?.id ?? crypto.randomUUID(),
    photo: r?.photo ?? null,
    revision:
      r && draftFor(r).ingredients === d.ingredients && r.yield === +d.count
        ? r.revision
        : crypto.randomUUID(),
    favorite: r?.favorite ?? false,
    timesMade: r?.timesMade ?? 0,
    lastMade: r?.lastMade ?? null,
    name: d.name.trim(),
    category: d.category.trim(),
    description: d.description.trim(),
    source: d.source.trim(),
    minutes: d.minutes ? +d.minutes : null,
    tags: [
      ...new Set(
        d.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      ),
    ],
    yield: +d.count,
    kind: d.kind,
    notes: lines(d.notes),
    ingredients: groups(d.ingredients).map((g) => ({
      label: g.label,
      items: g.rows.map(parseLine),
    })),
    method: groups(d.method).map((g) => ({
      label: g.label,
      steps: g.rows.map((s) => s.replace(/^\d+[.)]\s+/, '')),
    })),
  }
  try {
    findRecipe([recipe], recipe.id)
    for (const g of recipe.ingredients)
      for (const i of g.items)
        if ('amount' in i.measure) formatMeasure(i.measure, recipe.yield, 100)
  } catch {
    throw Error('Check quantities and make sure every ingredient and step has text.')
  }
  return recipe
}
export function exportText(r: Recipe) {
  const d = draftFor(r)
  return [
    '# ' + r.name,
    'Category: ' + d.category,
    'Yield: ' + d.count + ' ' + d.kind,
    d.minutes && 'Time: ' + d.minutes + ' min',
    d.tags && 'Tags: ' + d.tags,
    d.source && 'Source: ' + d.source,
    d.description,
    '## Ingredients',
    d.ingredients,
    '## Method',
    d.method,
    d.notes && '## Notes',
    d.notes,
  ]
    .filter(Boolean)
    .join('\n')
}
export function importText(text: string, base: Draft) {
  const input = lines(text)
  const draft = { ...base, ingredients: '', method: '' }
  let part: 'ingredients' | 'method' | 'notes' | 'description' = 'description'
  const seen = new Set<string>()
  const append = (s: string) => {
    draft[part] = seen.has(part) ? draft[part] + '\n' + s : s
    seen.add(part)
  }
  for (const raw of input) {
    const line = raw
      .replace(/^#+\s*/, '')
      .replaceAll('**', '')
      .trim()
    if (/^ingredients?:?$/i.test(line)) {
      part = 'ingredients'
      continue
    }
    if (/^(directions|instructions|steps|method|preparation):?$/i.test(line)) {
      part = 'method'
      continue
    }
    if (/^(kitchen )?notes?:?$/i.test(line)) {
      part = 'notes'
      continue
    }
    if (part === 'description') {
      const meta =
        /^(category|tags|source|time|total time|serves|servings|yield|title)\s*:?\s+(.+)$/i.exec(
          line
        )
      if (meta) {
        const key = meta[1].toLowerCase(),
          value = meta[2]
        if (key === 'category' || key === 'tags' || key === 'source') draft[key] = value
        else if (key === 'title') {
          draft.name = value
          seen.add('title')
        } else if (key.includes('time')) {
          const hours = /(\d+)\s*h/i.exec(value),
            minutes = /(\d+)\s*m/i.exec(value)
          draft.minutes = String(
            Number(hours?.[1] ?? 0) * 60 + Number(minutes?.[1] ?? 0) || parseInt(value)
          )
        } else {
          draft.count = String(parseInt(value))
          draft.kind = /pieces|items/i.test(value) ? 'pieces' : 'servings'
        }
        continue
      }
      if (!seen.has('title')) {
        draft.name = line
        seen.add('title')
        continue
      }
    }
    append(raw)
  }
  if (!draft.ingredients || !draft.method || !draft.name)
    throw Error(
      'Include a title, then Ingredients and Instructions on their own lines. Paste the recipe text, not just its link.'
    )
  return draft
}
