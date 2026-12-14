import { dateKey, dayOf } from '../../lib/planner-utils'
import { midnight } from '../journal/calendar'
export type Meal = { id: string; day: number | null; cooked: boolean; eventId?: string }
export type Change =
  | { kind: 'add' | 'move'; id: string; day: number | null }
  | { kind: 'remove'; id: string }
  | { kind: 'cook'; id: string }
  | { kind: 'undo'; id: string }
  | { kind: 'save'; name: string }
  | { kind: 'apply'; id: string }
export function weekDates(anchor: string, first: number) {
  const day = dayOf(anchor)
  const offset = (day.getDay() - first + 7) % 7
  return Array.from({ length: 7 }, (_, i) => dateKey(midnight(day, i - offset)))
}
export function membership(entries: Meal[]) {
  return {
    recipe_uuids: entries.map((m) => m.id),
    day_assignment_recipe_uuids: Object.fromEntries(
      entries.filter((m) => m.day !== null).map((m) => [m.id, m.day])
    ),
  }
}
export function additions(entries: Meal[], template: Meal[], ids: Set<string>) {
  const planned = new Set(entries.map((m) => m.id))
  return template
    .filter((m) => !planned.has(m.id) && ids.has(m.id))
    .map((m) => ({ ...m, cooked: false }))
}
export function revise(entries: Meal[], change: Change, ids: Set<string>, template?: Meal[]) {
  if (change.kind === 'apply') {
    if (!template) throw Error('Template unavailable')
    const extra = additions(entries, template, ids)
    if (!extra.length) throw Error('No new meals')
    return [...entries, ...extra]
  }
  if (change.kind === 'save' || change.kind === 'cook' || change.kind === 'undo')
    throw Error('Separate action')
  const current = entries.find((m) => m.id === change.id)
  if (current?.cooked) throw Error('Cooked meal')
  if (change.kind === 'remove') {
    if (!current) throw Error('Missing meal')
    return entries.filter((m) => m.id !== change.id)
  }
  const day = change.day
  if (day !== null && (!Number.isInteger(day) || day < 0 || day > 6)) throw Error('Invalid day')
  if (!ids.has(change.id)) throw Error('Missing recipe')
  if (change.kind === 'add' && !current) return [...entries, { id: change.id, day, cooked: false }]
  if (change.kind === 'move' && current)
    return entries.map((m) => (m === current ? { ...m, day } : m))
  throw Error('Meal changed')
}
