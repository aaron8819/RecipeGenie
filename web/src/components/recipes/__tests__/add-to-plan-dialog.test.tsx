import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { AddToPlanDialog } from "../add-to-plan-dialog"

const config = vi.hoisted(() => ({ week_start_day: 1 }))

vi.mock("@/hooks/use-planner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/use-planner")>()),
  useUserConfig: () => ({ data: config }),
  useAddRecipeToPlan: () => ({ isPending: false }),
}))
vi.mock("@/hooks/use-recipes", () => ({
  useRecipe: () => ({ data: { id: "fixture", name: "Soup" } }),
}))

afterEach(() => { vi.useRealTimers() })

it.each([
  [1, "Dec 14 - Dec 20", "Dec 21 - Dec 27"],
  [0, "Dec 13 - Dec 19", "Dec 20 - Dec 26"],
] as const)("labels weeks using local dates for start day %i", (first, current, next) => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 11, 15, 12))
  config.week_start_day = first
  render(<AddToPlanDialog open onOpenChange={vi.fn()} recipeId="fixture" />)
  expect(screen.getByText(current)).toBeInTheDocument()
  expect(screen.getByText(next)).toBeInTheDocument()
  fireEvent.click(screen.getByText("Another week"))
  fireEvent.click(screen.getByRole("button", { name: "Following custom week" }))
  expect(screen.getByText(first === 1 ? "Jan 4 - Jan 10" : "Jan 3 - Jan 9")).toBeInTheDocument()
  expect(document.querySelector("button button")).toBeNull()
})
