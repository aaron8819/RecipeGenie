import { buildList, type Basket, type Picked, type Row, type Selection } from './list'
import { nameKey } from './quick-add'

export const families = {
  Salt: [
    'salt',
    'sea salt',
    'kosher salt',
    'table salt',
    'fine salt',
    'fine sea salt',
    'flaky sea salt',
    'pink salt',
  ],
  'Black pepper': [
    'black pepper',
    'ground black pepper',
    'freshly ground black pepper',
    'black peppercorns',
  ],
}

export function grocery(name: string) {
  return nameKey(name.split(',')[0].replace(/\s*\(optional\)$/i, ''))
}
export function stockName(id: string): string {
  try {
    const value = JSON.parse(id)
    if (Array.isArray(value) && typeof value[0] === 'string') return value[0]
  } catch {}
  return id
}
export function reason(row: Row, b: Basket) {
  if (row.manual) return ''
  const key = grocery(row.name)
  if (b.pantry.includes(row.id) || b.staples?.some((n) => grocery(n) === key)) return 'In pantry'
  const rule = b.excluded?.find((n) => (' ' + key + ' ').includes(' ' + nameKey(n) + ' '))
  if (rule) return 'Usually skip · ' + rule
  for (const [family, members] of Object.entries(families)) {
    if (b.families?.includes(family) && members.includes(key))
      return 'Usually skip · ' + family + ' variants'
  }
  return ''
}
export function initial(p: Picked): Selection {
  return {
    revision: p.dish.revision,
    count: p.dish.yield ?? 1,
    omitted: p.dish.ingredients.flatMap((i, n) => (i.optional ? [String(n)] : [])),
  }
}
export function parts(p: Picked, s: Selection) {
  return p.dish.ingredients.map((ingredient, index) => {
    const single = { ...p, dish: { ...p.dish, ingredients: [ingredient] } }
    const row = buildList([single], [], { [p.key]: { ...s, omitted: [] } })[0]
    return { ingredient, index: String(index), row }
  })
}
export function activeTrip(b: Basket, week: string) {
  const keys = Object.keys(b.weeks).sort()
  return b.active ?? (b.weeks[week] ? week : keys.at(-1) ?? week)
}
