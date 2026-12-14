import { readPages } from '../../lib/read-pages'
import type { Meal } from './calendar'
export type Titles = Record<string, { name: string; photo: number | null }>
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
export function validIds(ids: string[]) {
  return ids.length > 0 && ids.length <= 50 && ids.every((id) => uuid.test(id))
}
export function journalReads(owner: string, get: (path: string) => Promise<Response>) {
  async function read(table: string, select: string, filters: URLSearchParams) {
    filters.set('select', 'user_id,' + select)
    filters.set('user_id', 'eq.' + owner)
    const res = await get('/rest/v1/' + table + '?' + filters)
    if (!res.ok) throw Error('Journal unavailable')
    const rows: unknown = await res.json()
    if (!Array.isArray(rows) || rows.some((r) => r.user_id !== owner))
      throw Error('Invalid journal response')
    return rows
  }
  return {
    async weekStart() {
      const rows = await read('user_config', 'week_start_day', new URLSearchParams())
      const first = rows[0]?.week_start_day ?? 1
      if (rows.length > 1 || !Number.isInteger(first) || first < 0 || first > 6)
        throw Error('Invalid week start')
      return first as number
    },
    async events(from: string, to: string) {
      const meals: Meal[] = []
      const seen = new Set<number>()
      const params = new URLSearchParams({ order: 'date_made.desc,id.desc', limit: '200' })
      params.append('date_made', 'gte.' + from)
      params.append('date_made', 'lt.' + to)
      for (;;) {
        const rows = await read('recipe_history', 'id,date_made,recipe_uuid', params)
        if (!rows.length) return meals
        for (const row of rows) {
          const { id, date_made: at, recipe_uuid: recipe } = row
          if (
            seen.has(id) ||
            !Number.isSafeInteger(id) ||
            typeof at !== 'string' ||
            !/^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)$/.test(at) ||
            !Number.isFinite(Date.parse(at)) ||
            (recipe !== null && !uuid.test(recipe))
          )
            throw Error('Invalid cooking event')
          const previous = meals.at(-1)
          if (
            previous &&
            Date.parse(at) === Date.parse(previous.at) &&
            at === previous.at &&
            id >= previous.id
          )
            throw Error('Invalid journal cursor')
          seen.add(id)
          meals.push({ id, at, recipe })
        }
        const last = meals[meals.length - 1]
        params.set(
          'or',
          '(date_made.lt.' + last.at + ',and(date_made.eq.' + last.at + ',id.lt.' + last.id + '))'
        )
      }
    },
    async titles(ids: string[]) {
      if (!validIds(ids)) throw Error('Invalid recipe selection')
      const rows = await readPages(
        (offset) =>
          read(
            'recipes',
            'recipe_uuid,name',
            new URLSearchParams({
              order: 'recipe_uuid.asc',
              offset: String(offset),
              recipe_uuid: 'in.(' + ids.join(',') + ')',
            })
          ),
        (row) => row.recipe_uuid,
        new Set(ids).size
      )
      const result: Titles = {}
      for (const row of rows) {
        if (!ids.includes(row.recipe_uuid) || typeof row.name !== 'string' || !row.name.trim())
          throw Error('Invalid recipe title')
        result[row.recipe_uuid] = { name: row.name, photo: null }
      }
      return result
    },
  }
}
