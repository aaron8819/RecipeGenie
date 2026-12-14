import { formatMeasure } from '../../domain/quantities/quantity'
import { ingredient, record } from '../recipes/row'
import { reconstructTrip } from './saved-trip'

type Get = (path: string) => Promise<Response>
async function read(owner: string, get: Get, table: string, select: string, order: string) {
  const query = new URLSearchParams({
    select: 'user_id,' + select,
    user_id: 'eq.' + owner,
    order,
    limit: '200',
  })
  const rows: Record<string, unknown>[] = []
  const seen = new Set<unknown>()
  for (;;) {
    query.set('offset', String(rows.length))
    const response = await get('/rest/v1/' + table + '?' + query)
    if (!response.ok) throw Error('Inventory unavailable')
    const page: unknown = await response.json()
    if (!Array.isArray(page)) throw Error('Invalid inventory')
    if (!page.length) return rows
    for (const value of page) {
      const row = record(value)
      const id = table === 'shopping_list' ? row.user_id : row.id
      if (row.user_id !== owner || typeof id !== 'string' || seen.has(id))
        throw Error('Unexpected inventory row')
      seen.add(id)
      rows.push(row)
    }
    if (table === 'shopping_list') return rows
  }
}

function snapshot(value: unknown, pantry: string[]) {
  const doc = record(value)
  const { purchases, unmatchedOverrides } = reconstructTrip(doc, undefined, pantry)
  const entries = record(doc.recipeEntries)
  const items = purchases.map((p) => {
    const status =
      p.location === 'already_have'
        ? 'Already have'
        : p.location !== 'items'
        ? 'Excluded'
        : p.checked === 'review'
        ? 'Review'
        : p.checked
        ? 'In cart'
        : 'To buy'
    const sources = p.parts.map((part) => {
      if (!part.recipe) return 'Manual addition'
      const title = record(entries[part.recipe]).recipeName
      return (
        (typeof title === 'string' && title.trim() ? title : 'Saved recipe') +
        ' · ' +
        part.servings +
        ' servings'
      )
    })
    const amounts = p.amounts.map((q) => {
      if (!q) return ''
      const raw = record(q)
      if (raw.exactPackageV1 || raw.exactQuantityV1) {
        try {
          const { measure } = ingredient({
            item: p.parts[0].name,
            amount: q.amount,
            unit: q.unit ?? '',
            authoredUnit: raw.exactAuthoredUnit,
            quantityV1: raw.exactQuantityV1,
            packageV1: raw.exactPackageV1,
          })
          // The saved amount may have been scaled since the recipe was written.
          return formatMeasure(measure, 1, 1, false)
        } catch {
          return 'Check saved amount'
        }
      }
      return [q.amount, q.unit].filter((v) => v != null && v !== '').join(' ')
    })
    return {
      id: p.ref,
      name: p.label ?? p.parts[0].name,
      status,
      sources,
      amount:
        amounts.length > 1 && amounts.some((a) => !a) ? 'Check saved amounts' : amounts.join(' + '),
    }
  })
  return {
    items,
    warning: unmatchedOverrides.length
      ? 'Some saved corrections could not be matched. Check the original list.'
      : '',
  }
}
export async function readInventory(owner: string, get: Get) {
  const [rows, stock] = await Promise.all([
    read(owner, get, 'shopping_list', 'document', 'user_id.asc'),
    read(owner, get, 'pantry_items', 'id,item', 'id.asc'),
  ])
  const pantry = stock
    .map((r) => {
      if (typeof r.item !== 'string' || !r.item.trim()) throw Error('Invalid pantry item')
      return r.item
    })
    .sort((a, b) => a.localeCompare(b))
  if (!rows.length) return { pantry, items: [], warning: '' }
  try {
    return { pantry, ...snapshot(rows[0].document, pantry) }
  } catch {
    return {
      pantry,
      items: [],
      warning: 'This saved trip needs review in the original kitchen. No changes were made.',
    }
  }
}
