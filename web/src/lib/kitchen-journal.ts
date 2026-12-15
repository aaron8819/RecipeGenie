export type Meal = { id: number; at: string; recipe: string | null }
export function midnight(day: Date, offset = 0) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset)
}
export function calendar(today: Date, first: number) {
  if (!Number.isInteger(first) || first < 0 || first > 6) throw Error('Invalid week start')
  const start = midnight(today, -42 - ((today.getDay() - first + 7) % 7))
  const end = midnight(today, 1)
  const weeks = Array.from({ length: 7 }, (_, i) => ({
    start: midnight(start, i * 7),
    end: i === 6 ? end : midnight(start, i * 7 + 7),
  }))
  return { start, end, weeks }
}
export function groupMeals(range: ReturnType<typeof calendar>, meals: Meal[]) {
  const seen = new Set<number>()
  const groups = range.weeks.map((w) => ({ ...w, items: [] as Meal[] }))
  for (const meal of meals) {
    const at = Date.parse(meal.at)
    if (!Number.isFinite(at) || !Number.isSafeInteger(meal.id) || seen.has(meal.id))
      throw Error('Invalid cooking history')
    seen.add(meal.id)
    const week = groups.find((w) => at >= w.start.getTime() && at < w.end.getTime())
    week?.items.push(meal)
  }
  for (const week of groups)
    week.items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id - a.id)
  return groups
}

/** Weeks run oldest first for the chart, but each week's meals are newest first. */
export function monthlyMeals(weeks: ReturnType<typeof groupMeals>, start: Date) {
  return weeks.slice().reverse().flatMap(week => week.items)
    .filter(meal => new Date(meal.at) >= start)
}
