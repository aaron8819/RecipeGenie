import React from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { RecipeDetailPage } from "../recipe-detail-page"
import type { Recipe } from "@/types/database"
import { canonicalizeRecipeFixture } from "@/test/recipe-fixtures"
import { createEmptyShoppingDocument } from "@/lib/shopping-document"

vi.mock("@/hooks/use-pantry", () => ({
  usePantryItems: () => ({ data: [], isLoading: false, isError: false }),
}))

vi.mock("@/hooks/shopping/use-shopping-document", () => ({
  useShoppingDocumentState: () => ({ data: { document: createEmptyShoppingDocument() }, isLoading: false, isError: false }),
}))

globalThis.React = React

const router = {
  back: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}
const favoriteMutateAsync = vi.fn()
const addShoppingMutateAsync = vi.fn()
const refetch = vi.fn()
const showToast = vi.fn()
const markMade = vi.fn()
const undoMade = vi.fn()
let recipeResult: {
  data: Recipe | null | undefined
  error: unknown
  isError: boolean
  isLoading: boolean
  isSuccess: boolean
}

vi.mock("next/navigation", () => ({
  useRouter: () => router,
}))

vi.mock("next/image", () => ({
  default: ({
    fill: _fill,
    priority: _priority,
    unoptimized: _unoptimized,
    alt,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & {
    fill?: boolean
    priority?: boolean
    unoptimized?: boolean
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt || ""} {...props} />
  ),
}))

vi.mock("@/hooks/use-recipes", () => ({
  useRecipe: () => ({
    ...recipeResult,
    refetch,
  }),
  useCategories: () => ({ data: ["Dinner"] }),
  useDeleteRecipe: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useToggleFavorite: () => ({
    mutateAsync: favoriteMutateAsync,
    isPending: false,
  }),
}))

vi.mock("@/hooks/use-planner", () => ({
  useMarkRecipeAsMade: () => ({ mutateAsync: markMade, isPending: false }),
  useRecipeHistoryStats: () => ({ data: [] }),
  useUnmarkRecipeAsMade: () => ({ mutate: undoMade }),
}))

vi.mock("@/hooks/use-shopping", () => ({
  useAddToShoppingList: () => ({
    mutateAsync: addShoppingMutateAsync,
    isPending: false,
  }),
}))

vi.mock("@/hooks/use-undo-toast", () => ({
  useUndoToast: () => ({ show: showToast }),
}))

vi.mock("../recipe-dialog", () => ({
  RecipeDialog: ({
    open,
    onOpenChange
  }: {
    open: boolean
    onOpenChange: (open: boolean) => void
  }) =>
    open ? (
      <div>
        Edit recipe dialog
        <button onClick={() => onOpenChange(false)}>Close editor</button>
      </div>
    ) : null
}))

vi.mock("../share-recipe-dialog", () => ({
  ShareRecipeDialog: () => null,
}))

vi.mock("../add-to-plan-dialog", () => ({
  AddToPlanDialog: () => null,
}))

function chooseOption(name: string) {
  fireEvent.pointerDown(screen.getByRole("button", { name: "More" }), { button: 0, ctrlKey: false })
  fireEvent.click(screen.getByRole("menuitem", { name }))
}

function makeRecipe(): Recipe {
  return canonicalizeRecipeFixture({
    id: "recipe-1",
    user_id: "user-1",
    name: "Curry",
    category: "Dinner",
    servings: 4,
    favorite: false,
    tags: [],
    fixtureIngredients: [{ item: "Onion", amount: 1, unit: "" }],
    fixtureInstructions: ["Cook it"],
    fixtureInstructionGroups: null,
    notes: [],
    image_url: null,
    prep_time_minutes: null,
    cook_time_minutes: null,
    total_time_minutes: null,
    created_at: null,
    updated_at: null,
  })
}

describe("RecipeDetailPage states", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    recipeResult = {
      data: undefined,
      error: null,
      isError: false,
      isLoading: true,
      isSuccess: false,
    }
  })

  it("renders an explicit loading state for direct URLs", () => {
    render(<RecipeDetailPage recipeId="recipe-1" />)

    expect(screen.getByLabelText("Loading recipe")).toBeInTheDocument()
  })

  it("renders missing-recipe state safely", () => {
    recipeResult = {
      data: null,
      error: null,
      isError: false,
      isLoading: false,
      isSuccess: true,
    }

    render(<RecipeDetailPage recipeId="missing" />)

    expect(screen.getByRole("heading", { name: "Recipe not found" })).toBeInTheDocument()
  })

  it("renders query errors with a retry action", () => {
    recipeResult = {
      data: undefined,
      error: new Error("offline"),
      isError: true,
      isLoading: false,
      isSuccess: false,
    }

    render(<RecipeDetailPage recipeId="recipe-1" />)
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))

    expect(screen.getByRole("heading", { name: "Couldn’t load recipe" })).toBeInTheDocument()
    expect(refetch).toHaveBeenCalledOnce()
  })

  it("undoes only the history record returned for this meal", async () => {
    recipeResult = { data: makeRecipe(), error: null, isError: false, isLoading: false, isSuccess: true }
    const saved = { recipeId: "recipe-1", historyId: 42 }
    markMade.mockResolvedValueOnce(saved)
    render(<RecipeDetailPage recipeId="recipe-1" />)
    chooseOption("Mark made")
    await waitFor(() => expect(showToast).toHaveBeenCalledOnce())
    showToast.mock.calls[0][0].onUndo()
    expect(undoMade).toHaveBeenCalledWith(saved, expect.objectContaining({ onError: expect.any(Function) }))
  })

  it("renders recipe data and keeps favorite and edit actions functional", async () => {
    recipeResult = {
      data: makeRecipe(),
      error: null,
      isError: false,
      isLoading: false,
      isSuccess: true,
    }
    favoriteMutateAsync.mockResolvedValueOnce(makeRecipe())

    render(<RecipeDetailPage recipeId="recipe-1" />)

    expect(screen.getByRole("heading", { name: "Curry", level: 1 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Add to favorites" }))
    chooseOption("Edit recipe")

    await waitFor(() => {
      expect(favoriteMutateAsync).toHaveBeenCalledWith({
        id: "recipe-1",
        favorite: false,
      })
    })
    expect(await screen.findByText("Edit recipe dialog")).toBeInTheDocument()
  })

  it("restores focus to the edit trigger after the editor closes", async () => {
    recipeResult = {
      data: makeRecipe(),
      error: null,
      isError: false,
      isLoading: false,
      isSuccess: true
    }
    render(<RecipeDetailPage recipeId="recipe-1" />)
    const trigger = screen.getByRole("button", { name: "More" })
    chooseOption("Edit recipe")
    const close = await screen.findByRole("button", { name: "Close editor" })
    close.focus()
    fireEvent.click(close)
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it("adds the currently selected yield to shopping with an exact scale", async () => {
    recipeResult = {
      data: {
        ...makeRecipe(),
        yield_metadata: {
          version: 1,
          authoredText: "4–5 servings",
          kind: "servings",
          range: {
            start: { numerator: "4", denominator: "1" },
            end: { numerator: "5", denominator: "1" },
            startLexeme: "4",
            endLexeme: "5",
            separator: "–",
          },
          scalingBasis: { numerator: "4", denominator: "1" },
        },
      },
      error: null,
      isError: false,
      isLoading: false,
      isSuccess: true,
    }
    addShoppingMutateAsync.mockResolvedValueOnce({
      added: 1,
      merged: 0,
      outcome: "applied",
    })

    render(<RecipeDetailPage recipeId="recipe-1" />)
    fireEvent.click(screen.getByRole("button", { name: "Increase yield" }))
    fireEvent.click(screen.getByRole("button", { name: "Add to Shopping List" }))
    expect(addShoppingMutateAsync).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/Selected yield for/)).toHaveValue(5)
    fireEvent.click(screen.getByRole("button", { name: /^Add \d+ ingredients?$/ }))

    await waitFor(() => {
      expect(addShoppingMutateAsync).toHaveBeenCalledWith({
        recipeIds: ["recipe-1"],
        selections: [expect.objectContaining({ recipeId: "recipe-1", selectedYield: 5, ingredientOrdinals: [0] })],
      })
    })
  })

  it("returns focus to the replacement Edit trigger after a saved recipe remount", async () => {
    recipeResult = {
      data: makeRecipe(), error: null, isError: false,
      isLoading: false, isSuccess: true,
    }
    const view = render(<RecipeDetailPage recipeId="recipe-1" />)
    const original = screen.getByRole("button", { name: "More" })
    chooseOption("Edit recipe")
    await screen.findByText("Edit recipe dialog")
    recipeResult.data = { ...makeRecipe(), updated_at: "2026-10-07T12:00:00Z" }
    view.rerender(<RecipeDetailPage recipeId="recipe-1" />)
    expect(original.isConnected).toBe(false)
    const close = await screen.findByRole("button", { name: "Close editor" })
    close.focus()
    fireEvent.click(close)
    await waitFor(() => expect(
      screen.getByRole("button", { name: "More" })
    ).toHaveFocus())
  })

  it("returns Shopping focus to the replacement trigger after source refresh", async () => {
    vi.useFakeTimers()
    recipeResult = {
      data: makeRecipe(),
      error: null,
      isError: false,
      isLoading: false,
      isSuccess: true,
    }
    const view = render(<RecipeDetailPage recipeId="recipe-1" />)
    try {
      const original = screen.getByRole("button", {
        name: "Add to Shopping List",
      })
      fireEvent.click(original)
      recipeResult.data = {
        ...makeRecipe(),
        updated_at: "2026-10-07T13:00:00Z",
      }
      view.rerender(<RecipeDetailPage recipeId="recipe-1" />)
      expect(original.isConnected).toBe(false)
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
      // Radix defers its close-autofocus event by one timer turn.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(
        screen.getByRole("button", { name: "Add to Shopping List" })
      ).toHaveFocus()
    } finally {
      await act(async () => {
        view.unmount()
        await vi.runAllTimersAsync()
      })
      vi.useRealTimers()
    }
  })

  it.each([
    ["recipes", "Back to recipes"],
    ["planner", "Back to planner"],
    ["shopping", "Back to shopping"],
  ] as const)(
    "uses the validated %s origin for its visible and accessible return label",
    async (source, label) => {
      recipeResult = {
        data: makeRecipe(),
        error: null,
        isError: false,
        isLoading: false,
        isSuccess: true,
      }
      render(
        <RecipeDetailPage
          recipeId="recipe-1"
          returnSource={source}
        />
      )

      const returnButton = await screen.findByRole("button", { name: label })
      expect(returnButton).toHaveTextContent(label)
      fireEvent.click(returnButton)

      expect(router.back).toHaveBeenCalledOnce()
      expect(router.replace).not.toHaveBeenCalled()
    }
  )

  it("preserves route return context across a detail-page refresh", async () => {
    recipeResult = {
      data: makeRecipe(),
      error: null,
      isError: false,
      isLoading: false,
      isSuccess: true,
    }
    const firstRender = render(
      <RecipeDetailPage
        recipeId="recipe-1"
        returnSource="planner"
      />
    )

    expect(
      await screen.findByRole("button", { name: "Back to planner" })
    ).toBeInTheDocument()
    firstRender.unmount()

    render(
      <RecipeDetailPage
        recipeId="recipe-1"
        returnSource="planner"
      />
    )

    expect(
      await screen.findByRole("button", { name: "Back to planner" })
    ).toBeInTheDocument()
  })

  it("uses the Recipes fallback for direct URLs without route context", () => {
    recipeResult = {
      data: makeRecipe(),
      error: null,
      isError: false,
      isLoading: false,
      isSuccess: true,
    }

    render(<RecipeDetailPage recipeId="recipe-1" />)
    fireEvent.click(
      screen.getByRole("button", { name: "Back to recipes" })
    )

    expect(router.back).not.toHaveBeenCalled()
    expect(router.replace).toHaveBeenCalledWith("/recipes")
  })
})
