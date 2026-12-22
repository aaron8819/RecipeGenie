import { it, expect } from 'vitest'
import { dayOf, weekOf } from '../../lib/planner-utils'
import { update, decodePlan, cookedMeals } from './plan'
const today = '2026-12-12'
const days = weekOf(dayOf(today))
const planned = { recipe: 'a', cooked: false }
it('builds Monday weeks across year and DST boundaries', () => {
  expect(weekOf(dayOf('2027-01-01'))[0]).toBe('2026-12-28')
  expect(weekOf(dayOf('2026-03-08'), 1)[0]).toBe('2026-03-09')
  expect(() => dayOf('2026-02-30')).toThrow()
})
it('only fills open dates through Sunday with unused recipes', () => {
  const start = { [days[1]]: planned }
  const plan = update(start, { type: 'fill', days, choices: ['a', 'b', 'c', 'd'] }, today)
  expect(Object.keys(plan)).toEqual([days[1], today, days[6]])
  expect(plan[today].recipe).toBe('b')
  expect(plan[days[6]].recipe).toBe('c')
  expect(start).toEqual({ [days[1]]: planned })
  expect(cookedMeals(plan)).toEqual([])
})
it('swaps without losing dinners and protects cooked dates', () => {
  const initial = { [days[1]]: planned, [today]: { recipe: 'b', cooked: false } }
  const swapped = update(initial, { type: 'move', day: today, to: days[1] }, today)
  expect(swapped[today]).toEqual(planned)
  expect(swapped[days[1]].recipe).toBe('b')
  const cooked = update(swapped, { type: 'cook', day: today }, today)
  expect(() => update(cooked, { type: 'move', day: days[1], to: today }, today)).toThrow()
  expect(() => update(cooked, { type: 'put', day: today, recipe: null }, today)).toThrow()
  expect(() => update({ [days[6]]: planned }, { type: 'cook', day: days[6] }, today)).toThrow()
})
it('logs repeated dinners separately at local noon and removes only the toggled date', () => {
  const cooked = { recipe: 'a', cooked: true }
  const plan = { [today]: cooked, [days[1]]: cooked }
  const events = cookedMeals(plan)
  expect(events[0].id).not.toBe(events[1].id)
  expect(new Date(events[0].at).getHours()).toBe(12)
  expect(cookedMeals(update(plan, { type: 'cook', day: today }, today))).toEqual([events[1]])
  expect(() => decodePlan('{"bad":{}}')).toThrow()
})
