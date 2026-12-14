import { slots, type Plan } from './plan'
import type { Summary } from '../recipes/model'
import { dayOf, dateKey } from '../../lib/planner-utils'

export type Template = { name: string; meals: { offset: number; recipe: string }[] }
export function capture(plan: Plan, days: string[]) {
  return days.flatMap((day, offset) =>
    slots(plan, day).map((k) => ({ offset, recipe: plan[k].recipe }))
  )
}
export function preview(
  t: Template,
  days: string[],
  plan: Plan,
  available: Summary[],
  today: string
) {
  const used = new Map<string, number>()
  return t.meals.map(({ offset, recipe }) => {
    const day = days[offset]
    const key = day + recipe
    const index = used.get(key) ?? 0
    used.set(key, index + 1)
    const name = available.find((r) => r.id === recipe)?.name
    const existing = slots(plan, day)
    const reason = !name
      ? 'Unavailable'
      : day < today
      ? 'Past date'
      : existing.filter((k) => plan[k].recipe === recipe).length > index
      ? 'Already planned'
      : ''
    return { day, recipe, name, reason, occupied: !!existing.length }
  })
}
export function candidates(
  recipes: Summary[],
  plan: Plan,
  days: string[],
  today: string,
  avoid: number,
  category: string
) {
  const used = new Set(capture(plan, days).map((m) => m.recipe))
  const start = dayOf(today)
  start.setDate(start.getDate() - avoid + 1)
  const threshold = dateKey(start)
  return recipes.filter(
    (r) =>
      !used.has(r.id) &&
      (!category || category === r.category) &&
      (!avoid ||
        !r.lastMade ||
        dateKey(new Date(r.lastMade.length === 10 ? r.lastMade + 'T12:00:00' : r.lastMade)) <
          threshold)
  )
}
export function decodeTemplates(raw: string) {
  const templates: Template[] = raw ? JSON.parse(raw) : []
  if (
    !Array.isArray(templates) ||
    templates.some(
      (t) =>
        !t ||
        typeof t.name !== 'string' ||
        !t.name.trim() ||
        !Array.isArray(t.meals) ||
        !t.meals.length ||
        t.meals.some(
          (m) =>
            !Number.isInteger(m.offset) ||
            m.offset < 0 ||
            m.offset > 6 ||
            typeof m.recipe !== 'string'
        )
    )
  )
    throw Error('Invalid templates')
  return templates
}
