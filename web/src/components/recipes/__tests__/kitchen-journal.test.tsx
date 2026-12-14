import React from "react"
import JournalPage from "@/app/(authenticated)/journal/page"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { KitchenJournal } from "../kitchen-journal"
import { calendar, groupMeals } from "@/lib/kitchen-journal"

const history = vi.hoisted(() => vi.fn())
const today = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-local-calendar-date", () => ({ useLocalCalendarDate: today }))
vi.mock("@/hooks/use-kitchen-journal", () => ({ useKitchenJournal: history }))
vi.mock("@/hooks/shared/user-config", () => ({
  useUserConfig: () => ({ isSuccess: true, data: { week_start_day: 0 } }),
}))
vi.mock("@/hooks/use-recipes", () => ({
  useRecipes: () => ({ data: [{ id: "a", name: "Apple tart" }] }),
}))
vi.mock("@/lib/supabase/storage", () => ({ getRecipeImageUrl: () => null }))

afterEach(() => { cleanup(); vi.resetAllMocks() })

it("opens on demand, preserves repeat cooks and missing recipes, then follows the local date", () => {
  today.mockReturnValue("2026-12-13")
  const at = new Date(2026, 11, 13, 12).toISOString()
  const weeks = groupMeals(calendar(new Date(2026, 11, 13), 0), [
    { id: 1, recipe: "a", at }, { id: 2, recipe: "a", at }, { id: 3, recipe: null, at },
  ])
  history.mockReturnValue({ data: weeks })
  const onRecipe = vi.fn()
  const view = render(<KitchenJournal onRecipe={onRecipe} />)
  expect(history).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Kitchen Journal" }))
  expect(history).toHaveBeenCalledWith(new Date(2026, 11, 13), 0, true)
  expect(screen.getByText("3 meals")).toBeInTheDocument()
  expect(screen.getByText(/1 dish/)).toBeInTheDocument()
  expect(screen.getByText(/1 day cooking/)).toBeInTheDocument()
  expect(screen.getByRole("button", { name: /Recipe unavailable/ })).toBeDisabled()
  expect(screen.getAllByText("Apple tart")).toHaveLength(2)
  fireEvent.click(screen.getAllByRole("button", { name: /Week of/ })[0])
  expect(screen.getByText("No meals recorded this week.")).toBeInTheDocument()
  today.mockReturnValue("2026-12-14")
  view.rerender(<KitchenJournal onRecipe={onRecipe} />)
  expect(history).toHaveBeenLastCalledWith(new Date(2026, 11, 14), 0, true)
  fireEvent.click(screen.getAllByRole("button", { name: /Week of/ })[6])
  fireEvent.click(screen.getAllByText("Apple tart")[0])
  expect(onRecipe).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }))
  expect(screen.queryByRole("dialog")).toBeNull()
})

it("offers retry for a failed history read", () => {
  const refetch = vi.fn()
  history.mockReturnValue({ isError: true, refetch })
  render(<KitchenJournal onRecipe={vi.fn()} />)
  fireEvent.click(screen.getByRole("button", { name: "Kitchen Journal" }))
  fireEvent.click(screen.getByRole("button", { name: "Retry" }))
  expect(refetch).toHaveBeenCalledOnce()
})

it("shows only this month, filters by date and pages across years", () => {
  today.mockReturnValue("2026-01-07")
  history.mockImplementation((end: Date) => ({
    data: groupMeals(calendar(end, 0), [
      { id: 1, at: "2026-01-02T12:00:00", recipe: "a" },
      { id: 2, at: "2025-12-31T12:00:00", recipe: null },
    ]),
  }))
  render(<JournalPage />)
  expect(screen.getByRole("link", {name: /Apple tart/})).toHaveAttribute("href", "/recipes/a?from=journal")
  expect(screen.queryByText("Recipe unavailable")).not.toBeInTheDocument()
  expect(screen.getByRole("button", {name:"Next month"})).toBeDisabled()
  fireEvent.click(screen.getByRole("button", {name:/January 3,/}))
  expect(screen.queryByText("Apple tart")).not.toBeInTheDocument()
  fireEvent.click(screen.getByText("Show all"))
  expect(screen.getByText("Apple tart")).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", {name:"Previous month"}))
  expect(screen.getByText("December 2025")).toBeInTheDocument()
  expect(screen.getByText("Recipe unavailable")).toBeInTheDocument()
})
