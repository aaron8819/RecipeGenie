import { recipes } from './recipes'
import type { Meal } from '../features/journal/calendar'
import type { Titles } from '../features/journal/reads'
export const journal = {
  weekStart: () => 1,
  events(from: string, to: string) {
    const events: Meal[] = []
    // Place sample meals safely inside local days, away from midnight transitions.
    const schedule = [
      [3, 5, 2],
      [],
      [2, 0, 1, 4, 3],
      [6, 7],
      [3, 4, 1, 2, 5, 0],
      [7, 3, null, 1],
      [3, 0],
    ]
    schedule.forEach((week, i) =>
      week.forEach((index, day) => {
        const date = new Date(i === 6 ? to : from)
        if (i === 6) date.setUTCHours(date.getUTCHours() - 6 - day * 5)
        else {
          date.setUTCDate(date.getUTCDate() + 7 * i + day)
          date.setUTCHours(date.getUTCHours() + 16)
        }
        events.push({
          id: events.length + 1,
          recipe: index === null ? null : recipes[index].id,
          at: date.toISOString(),
        })
      })
    )
    return events
  },
  titles(ids: string[]) {
    const result: Titles = {}
    for (const { id, name, photo } of recipes) if (ids.includes(id)) result[id] = { name, photo }
    return result
  },
}
