import { it, expect } from 'vitest'
import { capture, candidates, preview, decodeTemplates } from './weeks'
import { decodePlan, slots, cookedMeals, update } from './plan'
import { weekOf, dayOf } from '../../lib/planner-utils'
import { recipes } from '../../fixtures/recipes'
const today = '2026-12-12'
const days = weekOf(dayOf(today))
const a = recipes[0].id,
  b = recipes[1].id
const old = decodePlan(JSON.stringify({ [today]: { recipe: a, cooked: true } }))
it('preserves a legacy meal and handles a second cook independently', () => {
  const two = update(old, { type: 'append', meals: [{ day: today, recipe: a }] }, today)
  const second = slots(two, today)[1]
  const done = update(two, { type: 'cook', day: second }, today)
  const logged = cookedMeals(decodePlan(JSON.stringify(done)))
  expect(new Set(logged.map((m) => m.id)).size).toBe(2)
  expect(cookedMeals(update(done, { type: 'cook', day: second }, today))).toEqual(cookedMeals(old))
  expect(() => decodePlan(JSON.stringify({ [today + '~0']: two[second] }))).toThrow()
})
it('previews repeats, unavailable recipes, and occupied days without copying history', () => {
  const plan = update(
    old,
    {
      type: 'append',
      meals: [
        { day: today, recipe: a },
        { day: today, recipe: b },
        { day: days[1], recipe: b },
      ],
    },
    today
  )
  const t = { name: 'Regular', meals: capture(plan, days) }
  expect(preview(t, days, old, [recipes[0]], today).map((m) => m.reason)).toEqual([
    'Unavailable',
    'Already planned',
    '',
    'Unavailable',
  ])
  const next = weekOf(dayOf(today), 1)
  const add = preview(t, next, {}, recipes, today)
  const loaded = update({}, { type: 'append', meals: add }, today)
  expect(slots(loaded, next[5])).toHaveLength(3)
  expect(cookedMeals(loaded)).toEqual([])
  expect(() => decodeTemplates('[{"name":"bad","meals":[{"offset":9}]}]')).toThrow()
})
it('excludes recent recipes and every occupied slot from suggestions', () => {
  const plan = update(old, { type: 'append', meals: [{ day: today, recipe: b }] }, today)
  const list = recipes.map((r, i) => ({ ...r, lastMade: i === 2 ? today : null }))
  expect(candidates(list, plan, days, today, 7, '').map((r) => r.id)).toEqual(
    list.slice(3).map((r) => r.id)
  )
  const few = update(plan, { type: 'put', day: today + '~1', recipe: null }, today)
  expect(few).toEqual(old)
})
