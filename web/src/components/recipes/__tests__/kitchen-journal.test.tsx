import React from "react"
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
