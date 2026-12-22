'use server'
import { cookbook } from '../recipes/session'
import { parseFilters } from '../recipes/route-state'
import { dateKey, dayOf, toLocalNoonISOString } from '../../lib/planner-utils'
import { revise, weekDates, type Change } from './schedule'

// Local test server only.
const pending = new Set<string>()
export async function saveWeek(owner: string, start: string, version: string, change: Change) {
  const source = await cookbook()
  if (!source || !('planner' in source) || !source.writable || source.owner !== owner)
    return 'Sign in to the original kitchen again.'
  if (pending.has(owner)) return 'Another save is in progress. Refresh your week.'
  pending.add(owner)
  try {
    const days = weekDates(start, await source.journal.weekStart())
    if (days[0] !== start) return 'Week settings changed. Reopen the planner.'
    const store = source.planner
    const current = await store.week(start)
    if (current.version !== version) return 'This week changed. Refresh before saving again.'
    const { entries } = current
    if (change.kind === 'save') {
      const name = change.name.trim()
      if (!name || name.length > 80 || !entries.length) return 'Name a week with at least one meal.'
      await store.saveTemplate(name, entries)
    } else if (change.kind === 'undo') {
      const meal = entries.find((m) => m.id === change.id)
      if (!meal?.cooked || !meal.eventId) return 'This cook has no linked Journal entry.'
      await store.cook(start, meal.id, null, meal.eventId)
    } else if (change.kind === 'cook') {
      const meal = entries.find((m) => m.id === change.id)
      if (!meal || meal.cooked || meal.day === null || days[meal.day] > dateKey(new Date()))
        return 'Only scheduled meals through today can be marked cooked.'
      await store.cook(start, meal.id, toLocalNoonISOString(dayOf(days[meal.day])), null)
    } else {
      const recipes = await source.listRecipes(parseFilters({}))
      const ids = new Set(recipes.items.map((r) => r.id))
      const template =
        change.kind === 'apply'
          ? (await store.templates()).find((t) => t.id === change.id)?.entries
          : undefined
      const updated = revise(entries, change, ids, template)
      await store.schedule(start, current.version, updated)
    }
    return ''
  } catch {
    return 'Save not confirmed. Refresh to check your plan before trying again.'
  } finally {
    pending.delete(owner)
  }
}
