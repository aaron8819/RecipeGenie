import { expect, it } from "vitest"
import { mealSignals, suggestMeals } from "../meal-suggestions"

it("keeps swap category, recent meals and planned choices distinct without changing the input", () => {
  const choices = ["planned", "recent", "other", "slow", "fast", "favorite"].map(id => ({
    id, category: id === "other" ? "Lunch" : "Dinner",
    favorite: ["planned", "recent", "favorite"].includes(id),
    total_time_minutes: id === "fast" ? 25 : null,
  }))
  const history = new Map([["recent", "2026-03-01"]])
  expect(suggestMeals(choices, history, new Set(["planned"]), "Dinner").map(r => r.id))
    .toEqual(["favorite", "fast", "slow", "recent", "other", "planned"])
  expect(choices[0].id).toBe("planned")
  expect(mealSignals(choices[1], history)).toBe("Favorite · Recently cooked")
  expect(mealSignals(choices[4])).toBe("25 min")
})
