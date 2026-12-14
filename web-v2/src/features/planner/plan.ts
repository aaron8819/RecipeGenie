import { dayOf, toLocalNoonISOString } from '../../lib/planner-utils'

export type Dinner = { recipe: string; cooked: boolean }
export type Plan = Record<string, Dinner>
// Existing date keys remain valid. Additional meals get their own stable slot.
export function dateOf(slot: string) {
  return slot.split('~')[0]
}
export function slots(plan: Plan, date: string) {
  return Object.keys(plan).filter((k) => dateOf(k) === date)
}
export function nextSlot(plan: Plan, date: string) {
  if (!plan[date]) return date
  let index = 1
  while (plan[date + '~' + index]) index++
  return date + '~' + index
}
export type Change =
  | { type: 'append'; meals: { day: string; recipe: string }[] }
  | { type: 'put'; day: string; recipe: string | null }
  | { type: 'move'; day: string; to: string }
  | { type: 'cook'; day: string }
  | { type: 'fill'; days: string[]; choices: string[]; skip?: string[] }

export function update(plan: Plan, change: Change, today: string): Plan {
  const next = { ...plan }
  if (change.type === 'append') {
    for (const meal of change.meals) {
      dayOf(meal.day)
      next[nextSlot(next, meal.day)] = { recipe: meal.recipe, cooked: false }
    }
    return next
  }
  if (change.type === 'fill') {
    const used = new Set(change.days.flatMap((day) => slots(plan, day).map((k) => plan[k].recipe)))
    const options = [...new Set(change.choices)].filter((id) => !used.has(id))
    for (const day of change.days) {
      if (change.skip?.includes(day) || slots(plan, day).length || day < today) continue
      const recipe = options.shift()
      if (recipe) next[day] = { recipe, cooked: false }
    }
    return next
  }
  const { day } = change
  const current = plan[day]
  if (change.type === 'cook') {
    if (!current || dateOf(day) > today)
      throw Error('Only scheduled meals through today can be marked cooked.')
    next[day] = { ...current, cooked: !current.cooked }
  } else {
    if (current?.cooked) throw Error('Unmark this dinner as cooked before editing.')
    if (change.type === 'move') {
      if (!current || plan[change.to]?.cooked) throw Error('That dinner cannot be moved.')
      if (plan[change.to]) next[day] = plan[change.to]
      else delete next[day]
      next[change.to] = current
    } else if (change.recipe) next[day] = { recipe: change.recipe, cooked: false }
    else delete next[day]
  }
  return next
}

export const storageKey = 'recipe-genie:sample:dinners:v1'
export function decodePlan(raw: string | null): Plan {
  if (!raw) return {}
  const parsed = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('Invalid plan')
  for (const [day, dinner] of Object.entries(parsed)) {
    dayOf(dateOf(day))
    if (!/^\d{4}-\d\d-\d\d(?:~[1-9]\d{0,4})?$/.test(day)) throw Error('Invalid meal slot')
    if (
      !dinner ||
      typeof dinner !== 'object' ||
      !('recipe' in dinner) ||
      typeof dinner.recipe !== 'string' ||
      !('cooked' in dinner) ||
      typeof dinner.cooked !== 'boolean'
    )
      throw Error('Invalid dinner')
  }
  return parsed
}
export function cookedMeals(plan: Plan) {
  return Object.entries(plan)
    .filter(([, meal]) => meal.cooked)
    .map(([key, meal]) => ({
      id: -Number(dateOf(key).replaceAll('-', '')) * 100000 - Number(key.split('~')[1] ?? 0),
      at: toLocalNoonISOString(dayOf(dateOf(key))),
      recipe: meal.recipe,
    }))
}
