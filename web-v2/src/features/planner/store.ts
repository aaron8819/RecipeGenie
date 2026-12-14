import { readPages } from '../../lib/read-pages'
import { meals } from '../recipes/compatibility'
import { record } from '../recipes/row'
import { membership, type Meal } from './schedule'
type Write = (path: string, method: 'POST' | 'PATCH', body: object) => Promise<Response>
const fields = 'recipe_uuids,day_assignment_recipe_uuids'
export function plannerStore(
  owner: string,
  get: (path: string) => Promise<Response>,
  write?: Write
) {
  async function read(table: string, params: Record<string, string>) {
    const query = new URLSearchParams({
      ...params,
      user_id: 'eq.' + owner,
      select: 'user_id,' + params.select,
    })
    const res = await get('/rest/v1/' + table + '?' + query)
    if (!res.ok) throw Error('Planner unavailable')
    const rows: unknown = await res.json()
    if (!Array.isArray(rows) || rows.some((row) => row.user_id !== owner))
      throw Error('Invalid plan')
    return rows.map(record)
  }
  async function commit(path: string, method: 'POST' | 'PATCH', body: object) {
    if (!write) throw Error('Read-only kitchen')
    const res = await write(path, method, body)
    if (!res.ok) throw Error('Save failed')
    const rows: unknown = await res.json()
    if (!Array.isArray(rows) || rows.length !== 1) throw Error('Plan changed')
    return record(rows[0])
  }
  return {
    async week(start: string) {
      const rows = await read('weekly_plans', {
        select: fields + ',made_recipe_uuids,week_date,scale,generated_at',
        week_date: 'eq.' + start,
      })
      if (!rows.length) return { entries: [] as Meal[], version: 'new', scale: 1 }
      const row = rows[0]
      if (rows.length !== 1 || row.week_date !== start) throw Error('Invalid week')
      const entries: Meal[] = meals(row, !!write)
      if (write && entries.some((m) => m.cooked)) {
        const events = await readPages(
          (offset) =>
            read('recipe_history', {
              offset: String(offset),
              limit: '200',
              order: 'id.asc',
              select: 'id::text,recipe_uuid',
              planned_week: 'eq.' + start,
            }),
          (row) => row.id
        )
        for (const meal of entries) {
          const event = events.find((e) => e.recipe_uuid === meal.id)
          if (meal.cooked && typeof event?.id === 'string' && /^[1-9]\d*$/.test(event.id))
            meal.eventId = event.id
        }
      }
      return {
        entries,
        version: JSON.stringify([row.generated_at, entries, row.scale, row.made_recipe_uuids]),
        scale: Number(row.scale ?? 1),
      }
    },
    async templates() {
      const rows = await readPages(
        (offset) =>
          read('plan_templates', {
            offset: String(offset),
            limit: '200',
            select: 'id,name,' + fields,
            order: 'name.asc,id.asc',
          }),
        (row) => row.id
      )
      return rows.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        entries: meals(row, !!write),
      }))
    },
    async saveTemplate(name: string, entries: Meal[]) {
      const row = await commit('plan_templates?select=user_id', 'POST', {
        user_id: owner,
        name,
        ...membership(entries),
      })
      if (row.user_id !== owner) throw Error('Invalid template')
    },
    async schedule(start: string, version: string, entries: Meal[]) {
      const query = new URLSearchParams({ select: 'user_id,week_date' })
      const insert = version === 'new'
      if (!insert) {
        const [timestamp, original, , made] = JSON.parse(version) as [
          string | null,
          Meal[],
          number,
          string[]
        ]
        query.set('week_date', 'eq.' + start)
        query.set('user_id', 'eq.' + owner)
        query.set('generated_at', timestamp ? 'eq.' + timestamp : 'is.null')
        query.set('made_recipe_uuids', 'eq.{' + made.join(',') + '}')
        query.set('recipe_uuids', 'eq.{' + original.map((m) => m.id).join(',') + '}')
        query.set(
          'day_assignment_recipe_uuids',
          'eq.' + JSON.stringify(membership(original).day_assignment_recipe_uuids)
        )
      }
      const row = await commit('weekly_plans?' + query, insert ? 'POST' : 'PATCH', {
        ...membership(entries),
        ...(insert
          ? { user_id: owner, week_date: start }
          : { generated_at: new Date().toISOString() }),
      })
      if (row.user_id !== owner || row.week_date !== start) throw Error('Invalid save')
    },
    async cook(start: string, id: string, at: string | null, undoId: string | null) {
      const result = await commit('rpc/record_planned_cook', 'POST', {
        p_recipe_uuid: id,
        p_week_date: start,
        p_undo_id: undoId,
        p_made_at: at,
      })
      if (
        result.action !== (undoId ? 'unmarked' : 'marked') ||
        result.recipe_uuid !== id ||
        result.week_date !== start
      )
        throw Error('Unconfirmed cook')
    },
  }
}
