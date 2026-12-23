import React from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { MealPlanner } from "../meal-planner"
import { getWeekStartDate } from "../meal-planner.utils"
import type { Recipe, UserConfig, WeeklyPlan } from "@/types/database"
import { canonicalizeRecipeFixture, type RecipeFixtureInput } from "@/test/recipe-fixtures"

globalThis.React = React

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const generatePlanMutateAsync = vi.fn()
const swapRecipeMutateAsync = vi.fn()
const markRecipeMadeMutateAsync = vi.fn()
const markRecipeMadeMutate = vi.fn()
const addToShoppingListMutateAsync = vi.fn()
const undoToastShow = vi.fn()
const removeFromPlanMutate = vi.fn()
const addRecipeToPlanMutate = vi.fn()
const routerPush = vi.fn()

vi.mock('@/components/shopping/shopping-selection-dialog', () => ({
  ShoppingSelectionDialog: ({ open, recipes, onSubmit, onOpenChange, onCloseAutoFocus }: {
    open: boolean; recipes: Recipe[];
    onOpenChange: (open: boolean) => void;
    onCloseAutoFocus: (event: Event) => void;
    onSubmit: (selections: import('@/lib/shopping-selection').ShoppingRecipeSelection[]) => Promise<void>
  }) => open ? <><button onClick={() => void onSubmit(recipes.map(recipe => ({
    recipeId: recipe.id, selectedYield: recipe.servings,
    ingredientOrdinals: [0], contentSnapshot: 'fixture',
  })))}>Add selected ingredients</button><button onClick={() => {
    onOpenChange(false)
    onCloseAutoFocus(new Event('close', { cancelable: true }))
  }}>Dismiss Shopping</button></> : null,
}))

vi.mock('@/hooks/use-replace-planned-recipe', () => ({
  useReplacePlannedRecipe: () => ({ mutateAsync: swapRecipeMutateAsync }),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: routerPush,
    replace: vi.fn(),
    back: vi.fn(),
  }),
}))

let currentWeeklyPlan: WeeklyPlan
let planReadFailed = false
let planReadLoading = false
let planReadHasData = true
const retryPlanRead = vi.fn()
let currentUserConfig: UserConfig
let currentRecipes: Recipe[]
let currentWeeklyPlanRecipes: Recipe[]
let currentShoppingSourceRecipes: string[]
let requestedWeekDate: string
let requestedWeekDates: string[]

vi.mock("next/image", () => ({
  default: ({
    fill: _fill,
    unoptimized: _unoptimized,
    alt,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & {
    fill?: boolean
    unoptimized?: boolean
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt || ""} {...props} />
  ),
}))

vi.mock("@dnd-kit/core", () => ({
  DndContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DragOverlay: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PointerSensor: function PointerSensor() {
    return null
  },
  closestCenter: {},
  useDraggable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: () => {},
    transform: null,
    isDragging: false,
  }),
  useDroppable: () => ({
    setNodeRef: () => {},
    isOver: false,
  }),
  useSensor: () => ({}),
  useSensors: () => [],
}))

vi.mock("@dnd-kit/modifiers", () => ({
  snapCenterToCursor: () => null,
}))

vi.mock("@dnd-kit/utilities", () => ({
  CSS: {
    Translate: {
      toString: () => "",
    },
  },
}))

vi.mock("@/hooks/use-planner", () => ({
  useWeeklyPlan: (weekDate: string) => {
    requestedWeekDate = weekDate
    requestedWeekDates.push(weekDate)
    return {
    data: planReadHasData ? currentWeeklyPlan : undefined,
    isLoading: false,
    isError: planReadFailed,
    isPending: planReadLoading,
    refetch: retryPlanRead,
    }
  },
  useWeeklyPlanRecipes: () => ({
    data: currentWeeklyPlanRecipes,
  }),
  useUserConfig: () => ({
    data: currentUserConfig,
  }),
  useUpdateUserConfig: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useGenerateMealPlan: () => ({
    mutateAsync: generatePlanMutateAsync,
    isPending: false,
  }),
  useFetchRecipeIds: () => ({
    mutateAsync: vi.fn(),
  }),
  useSwapRecipe: () => ({
    mutateAsync: swapRecipeMutateAsync,
    isPending: false,
  }),
  useMarkRecipeMade: () => ({
    mutateAsync: markRecipeMadeMutateAsync,
    mutate: markRecipeMadeMutate,
    isPending: false,
  }),
  useRemoveRecipeFromPlan: () => ({
    mutate: removeFromPlanMutate,
    isPending: false,
  }),
  useAddRecipeToPlan: () => ({
    mutate: addRecipeToPlanMutate,
    isPending: false,
  }),
  useRecentRecipeHistory: () => ({
    data: [],
  }),
  useRecipeHistoryStats: () => ({
    data: [],
  }),
  useSaveDayAssignments: () => ({
    mutate: vi.fn(),
  }),
  usePlannerCategories: () => ["Dinner"],
  useSaveWeeklyPlan: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}))

vi.mock("@/hooks/use-shopping", () => ({
  useAddToShoppingList: () => ({
    mutateAsync: addToShoppingListMutateAsync,
    isPending: false,
  }),
  useShoppingList: () => ({
    // Pantry projection can be unavailable while Shopping selections are known.
    data: undefined,
    selections: currentShoppingSourceRecipes.map((recipeId) => ({ recipeId })),
  }),
}))

vi.mock("@/hooks/use-undo-toast", () => ({
  useUndoToast: () => ({
    show: undoToastShow,
  }),
}))

vi.mock("@/hooks/use-recipes", () => ({
  useCategories: () => ({
    data: ["Dinner"],
  }),
  useToggleFavorite: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useRecipes: () => ({
    data: currentRecipes,
  }),
}))

vi.mock("../add-recipe-to-plan-modal", () => ({
  AddRecipeToPlanModal: () => null,
}))

vi.mock("../plan-settings-modal", () => ({
  PlanSettingsModal: () => null,
}))

vi.mock("../load-template-dialog", () => ({
  LoadTemplateDialog: () => null,
}))

vi.mock("../save-template-dialog", () => ({
  SaveTemplateDialog: () => null,
}))

vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children, value }: { children: React.ReactNode; value: string }) => (
    <div data-value={value}>{children}</div>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <button type="button">{children}</button>,
  SelectValue: () => <span>Select value</span>,
}))

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({
    children,
    onClick,
    disabled,
    ...props
  }: {
    children: React.ReactNode
    onClick?: () => void
    disabled?: boolean
    title?: string
  }) => (
    <button type="button" onClick={onClick} disabled={disabled} {...props}>
      {children}
    </button>
  ),
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuSub: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuSubTrigger: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
  DropdownMenuSubContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({
    open,
    children,
  }: {
    open: boolean
    children: React.ReactNode
    onOpenChange?: (open: boolean) => void
  }) => (open ? <div>{children}</div> : null),
  AlertDialogAction: ({
    children,
    onClick,
    disabled,
    className,
  }: {
    children: React.ReactNode
    onClick?: () => void
    disabled?: boolean
    className?: string
  }) => (
    <button type="button" onClick={onClick} disabled={disabled} className={className}>
      {children}
    </button>
  ),
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => <button type="button">{children}</button>,
  AlertDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PopoverContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock("@/components/ui/calendar", () => ({
  Calendar: () => <div>Calendar</div>,
}))

vi.mock("@/components/ui/empty-state", () => ({
  EmptyState: ({
    title,
    description,
    action,
  }: {
    title: string
    description: string
    action?: { label: string; onClick: () => void }
  }) => (
    <div>
      <div>{title}</div>
      <div>{description}</div>
      {action ? <button type="button" onClick={action.onClick}>{action.label}</button> : null}
    </div>
  ),
}))

vi.mock("../meal-planner-components", () => ({
  PlannerActionBar: ({
    leading,
    children,
  }: {
    leading?: React.ReactNode
    children: React.ReactNode
  }) => (
    <div>
      {leading}
      {children}
    </div>
  ),
  PlannerDaySection: React.forwardRef<HTMLElement, {
    children: React.ReactNode
    header?: React.ReactNode
    headerClassName?: string
    as?: string
  } & React.HTMLAttributes<HTMLElement>>(function MockPlannerDaySection({ children, header, headerClassName: _headerClassName, as: _as, ...props }, ref) {
    return (
      <section ref={ref} {...props}>
        {header}
        {children}
      </section>
    )
  }),
  PlannerDesktopWeekShell: ({
    children,
  }: {
    children: React.ReactNode
  }) => (
    <div>
      {children}
    </div>
  ),
  PlannerDayAddButton: ({ ariaLabel }: { ariaLabel: string }) => (
    <button type="button" aria-label={ariaLabel}>
      Add Meal
    </button>
  ),
  PlannerEmptyWeekPanel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PlannerMobileHeader: ({
    weekLabel,
    controls,
  }: {
    weekLabel?: string
    controls?: React.ReactNode
  }) => (
    <div>
      <h2>{weekLabel}</h2>
      {controls}
    </div>
  ),
  PlannerMobileTabBar: ({
    tabs,
  }: {
    tabs: Array<{ key: string; label: string; onClick: () => void }>
  }) => (
    <div>
      {tabs.map((tab) => (
        <button key={tab.key} type="button" onClick={tab.onClick}>
          {tab.label}
        </button>
      ))}
    </div>
  ),
  PlannerSectionShell: ({ children, header }: { children: React.ReactNode; header?: React.ReactNode }) => (
    <section>
      {header}
      {children}
    </section>
  ),
}))

function recipeFixture(overrides: RecipeFixtureInput = {}): Recipe {
  return canonicalizeRecipeFixture({
    id: "recipe-1",
    user_id: "user-1",
    name: "Planner Recipe",
    category: "Dinner",
    servings: 4,
    fixtureIngredients: [],
    fixtureInstructions: [],
    tags: null,
    image_url: null,
    favorite: false,
    created_at: null,
    updated_at: null,
    ...overrides,
  })
}

function weeklyPlanFixture(overrides: Partial<WeeklyPlan> = {}): WeeklyPlan {
  return {
    user_id: "user-1",
    week_date: getWeekStartDate(new Date(), 1),
    recipe_ids: [],
    made_recipe_ids: [],
    day_assignments: null,
    scale: 1,
    generated_at: null,
    ...overrides,
  }
}

function userConfigFixture(overrides: Partial<UserConfig> = {}): UserConfig {
  return {
    user_id: "user-1",
    week_start_day: 1,
    categories: null,
    default_selection: { Dinner: 1 },
    enabled_planner_categories: null,
    history_exclusion_days: 14,
    excluded_days: [],
    onboarding_completed_at: null,
    preferred_days: [],
    auto_assign_days: false,
    ...overrides,
  }
}

function setDesktopMatchMedia(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches,
      media: "(min-width: 1024px)",
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

describe("MealPlanner interactions", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    planReadFailed = false
    planReadLoading = false
    planReadHasData = true
    setDesktopMatchMedia(true)

    currentWeeklyPlan = weeklyPlanFixture({
      recipe_ids: ["recipe-1"],
      day_assignments: {
        "recipe-1": 1,
      },
    })
    currentUserConfig = userConfigFixture()
    currentRecipes = [recipeFixture()]
    currentWeeklyPlanRecipes = [recipeFixture()]
    currentShoppingSourceRecipes = []
    requestedWeekDate = ""
    requestedWeekDates = []
    window.sessionStorage.clear()
  })

  it.each([true, false])('Today jumps to its day without filtering the mobile week (empty=%s)', async (empty) => {
    setDesktopMatchMedia(false)
    if (empty) {
      currentWeeklyPlan = weeklyPlanFixture({ recipe_ids: [] })
      currentWeeklyPlanRecipes = []
    }
    const scroll = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll })
    render(<MealPlanner routeWeek="2026-08-10" />)
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' }))
    expect(requestedWeekDate).toBe(getWeekStartDate(new Date(), 1))
    expect(document.querySelectorAll('[data-day-date]')).toHaveLength(7)
    expect(document.activeElement).toHaveAttribute('data-day-date')
    expect(markRecipeMadeMutateAsync).not.toHaveBeenCalled()
  })

  it('keeps cooked, Swap and Shopping controls visible for a cooked mobile meal', () => {
    setDesktopMatchMedia(false)
    currentWeeklyPlan = weeklyPlanFixture({ recipe_ids: ['recipe-1'], made_recipe_ids: ['recipe-1'], day_assignments: { 'recipe-1': 1 } })
    currentShoppingSourceRecipes = ['recipe-1']
    render(<MealPlanner />)
    expect(screen.getByRole('button', { name: 'Mark Planner Recipe as not cooked' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Swap Planner Recipe' })).toBeDisabled()
    const shopping = screen.getByRole('button', { name: 'Add Planner Recipe ingredients to Shopping' })
    expect(shopping).toBeEnabled()
    expect(screen.getByText('Review changes in Shopping')).toBeInTheDocument()
    fireEvent.click(shopping)
    expect(screen.getByRole('button', { name: 'Add selected ingredients' })).toBeInTheDocument()
    expect(addToShoppingListMutateAsync).not.toHaveBeenCalled()
  })

  it.each([true, false])('hides unavailable meals and replacement controls after a failed read (cached: %s), and retries without writes', (hasData) => {
    planReadFailed = true
    planReadHasData = hasData
    const { rerender } = render(<MealPlanner />)
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load this week's plan")
    expect(screen.queryByText('Planner Recipe')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Generate Plan' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add meal' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retryPlanRead).toHaveBeenCalledTimes(1)
    planReadFailed = false
    planReadHasData = true
    rerender(<MealPlanner />)
    expect(screen.getByText('Planner Recipe')).toBeInTheDocument()
    expect(generatePlanMutateAsync).not.toHaveBeenCalled()
    expect(addRecipeToPlanMutate).not.toHaveBeenCalled()
  })

  it('does not present a pending read as a successfully empty week', () => {
    planReadLoading = true
    render(<MealPlanner />)
    expect(screen.getByRole('status')).toHaveTextContent("Loading this week's plan")
    expect(screen.queryByRole('button', { name: 'Add meal' })).not.toBeInTheDocument()
  })

  it('offers plan actions for a successfully loaded empty week', () => {
    currentWeeklyPlan = weeklyPlanFixture({ recipe_ids: [] })
    currentWeeklyPlanRecipes = []
    render(<MealPlanner />)
    expect(screen.getAllByRole('button', { name: 'Add meal' })[0]).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Generate Plan' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it.each(['Add Planner Recipe ingredients to Shopping', 'Shop week: add planned meal ingredients to shopping'])(
    'returns focus to the actual pointer trigger: %s', (name) => {
      render(<MealPlanner />)
      const previous = screen.getAllByRole('button', { name: 'Next week' })[0]
      previous.focus()
      const trigger = screen.getByRole('button', { name })
      // fireEvent, like WebKit pointer opening, does not focus the clicked button.
      fireEvent.click(trigger)
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss Shopping' }))
      expect(trigger).toHaveFocus()
    },
  )

  it.each(['removed', 'disabled'])('uses a safe fallback when the Shopping trigger is %s', (state) => {
    render(<MealPlanner />)
    const trigger = screen.getByRole('button', { name: 'Add Planner Recipe ingredients to Shopping' })
    fireEvent.click(trigger)
    if (state === 'removed') trigger.remove()
    else trigger.setAttribute('disabled', '')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Shopping' }))
    expect(screen.getByLabelText('Meal planner')).toHaveFocus()
  })

  it("keeps regenerate confirmation in context on failure and closes it only after a confirmed retry success", async () => {
    generatePlanMutateAsync
      .mockRejectedValueOnce(new Error("Planner offline"))
      .mockResolvedValueOnce(undefined)

    render(<MealPlanner />)

    fireEvent.click(screen.getByRole("button", { name: "Generate Plan" }))
    fireEvent.click(screen.getByRole("button", { name: "Generate New Plan" }))

    await waitFor(() => {
      const alerts = screen.getAllByRole("alert")
      expect(alerts[0]).toHaveTextContent("Planner offline")
      expect(alerts[1]).toHaveTextContent("Planner offline")
    })

    expect(screen.getByText("Replace existing plan?")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Generate New Plan" }))

    await waitFor(() => {
      expect(generatePlanMutateAsync).toHaveBeenCalledTimes(2)
    })

    await waitFor(() => {
      expect(screen.queryByText("Replace existing plan?")).not.toBeInTheDocument()
    })
  })

  it("waits for mark-made success before showing undo feedback and disables the active control while pending", async () => {
    const pendingMark = deferred<unknown>()
    markRecipeMadeMutateAsync.mockReturnValueOnce(pendingMark.promise)

    render(<MealPlanner />)

    const markButton = screen.getByTitle("Mark as cooked")
    fireEvent.click(markButton)

    await waitFor(() => {
      expect(screen.getByTitle("Mark as cooked")).toBeDisabled()
    })

    expect(undoToastShow).not.toHaveBeenCalled()

    await act(async () => {
      pendingMark.resolve(undefined)
      await pendingMark.promise
    })

    await waitFor(() => {
      expect(undoToastShow).toHaveBeenCalledWith(
        expect.objectContaining({
          message: '"Planner Recipe" marked as made',
          onUndo: expect.any(Function),
        })
      )
    })
  })

  it("surfaces swap failures to the user and clears the pending state after the request settles", async () => {
    const pendingSwap = deferred<unknown>()
    swapRecipeMutateAsync.mockReturnValueOnce(pendingSwap.promise)

    currentRecipes = [...currentRecipes, { ...currentRecipes[0], id: 'replacement', name: 'Replacement Recipe' }]
    render(<MealPlanner />)

    fireEvent.click(screen.getByTitle("Swap recipe"))
    expect(swapRecipeMutateAsync).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }))

    await waitFor(() => {
      expect(screen.getByTitle("Swap recipe")).toBeDisabled()
    })

    await act(async () => {
      pendingSwap.reject(new Error("No more Dinner recipes available"))
      try {
        await pendingSwap.promise
      } catch {}
    })

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('No more Dinner recipes available')
    })

    expect(screen.getByTitle("Swap recipe")).toBeEnabled()
  })

  it("closes the swap dialog when browser navigation changes the displayed week", async () => {
    const view = render(<MealPlanner routeWeek="2026-08-10" />)
    fireEvent.click(screen.getByTitle("Swap recipe"))
    expect(screen.getByRole('heading', { name: 'Swap meal' })).toBeInTheDocument()
    view.rerender(<MealPlanner routeWeek="2026-08-17" />)
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Swap meal' })).not.toBeInTheDocument())
    expect(swapRecipeMutateAsync).not.toHaveBeenCalled()
  })

  it("confirms the new day after a swap without changing Shopping or replacing Undo", async () => {
    currentShoppingSourceRecipes = ['recipe-1']
    currentRecipes = [...currentRecipes, { ...currentRecipes[0], id: 'replacement', name: 'Replacement Recipe' }]
    swapRecipeMutateAsync.mockResolvedValueOnce(undefined)
    render(<MealPlanner routeWeek="2026-08-10" />)
    fireEvent.click(screen.getByTitle("Swap recipe"))
    expect(screen.getByText(/Its ingredients stay in Shopping/)).toBeVisible()
    fireEvent.change(screen.getByLabelText('Scheduled day'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Swap with Replacement Recipe' }))
    await waitFor(() => expect(undoToastShow).toHaveBeenCalledWith({
      message: "Meal swapped for Wed. Shopping is unchanged.",
      queueBehavior: "enqueue",
    }))
    expect(swapRecipeMutateAsync).toHaveBeenCalledWith({
      weekDate: '2026-08-10', oldRecipeId: 'recipe-1', replacementRecipeId: 'replacement',
      dayOfWeek: 3, expectedDayOfWeek: 1,
    })
    expect(addToShoppingListMutateAsync).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Review Shopping' }))
    expect(routerPush).toHaveBeenCalledWith('/shopping')
  })

  it("shows remove undo only after confirmed success", async () => {
    let pendingCallbacks:
      | {
          onSuccess?: () => void
          onSettled?: () => void
        }
      | undefined

    removeFromPlanMutate.mockImplementation((_variables, callbacks) => {
      pendingCallbacks = callbacks
    })

    render(<MealPlanner />)

    fireEvent.click(screen.getByTitle("Remove"))

    expect(undoToastShow).not.toHaveBeenCalled()

    act(() => {
      pendingCallbacks?.onSuccess?.()
      pendingCallbacks?.onSettled?.()
    })

    await waitFor(() => {
      expect(undoToastShow).toHaveBeenCalledWith(
        expect.objectContaining({
          message: '"Planner Recipe" removed from plan',
          onUndo: expect.any(Function),
        })
      )
    })
  })

  it("shows when a planned recipe is already in Shopping and explains that re-adding will merge updates", () => {
    currentShoppingSourceRecipes = ["recipe-1"]

    render(<MealPlanner />)

    expect(screen.getAllByText("Review changes in Shopping").length).toBeGreaterThan(0)
    expect(
      screen.getByText("Shopping has selections for every planned recipe. Review quantities and ingredient changes.")
    ).toBeInTheDocument()
    expect(
      screen.getByText("Shopping rows keep recipe source labels, so you can trace each item back to this plan.")
    ).toBeInTheDocument()
  })

  it("does not show a shopping warning when no planned recipes have been sent to Shopping", () => {
    currentShoppingSourceRecipes = []

    render(<MealPlanner />)

    expect(screen.queryByText("None of this plan has been sent to Shopping yet.")).not.toBeInTheDocument()
    expect(
      screen.queryByText("Shopping rows keep recipe source labels, so you can trace each item back to this plan.")
    ).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Shop week: add planned meal ingredients to shopping" })).toBeInTheDocument()
    expect(screen.getByText("Planner Recipe")).toBeInTheDocument()
  })

  it("keeps the bulk shopping action in its neutral state when nothing new is added", async () => {
    addToShoppingListMutateAsync.mockResolvedValueOnce({
      added: 0,
      merged: 2,
    })

    render(<MealPlanner />)

    const cartButton = screen.getByRole("button", { name: "Shop week: add planned meal ingredients to shopping" })
    fireEvent.click(cartButton)
    expect(addToShoppingListMutateAsync).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Add selected ingredients' }))

    await waitFor(() => {
      expect(undoToastShow).toHaveBeenCalledWith({
        message: "Merged 2 shopping items with items already on the shopping list",
        duration: 4000,
      })
    })

    expect(screen.getByRole("button", { name: "Shop week: add planned meal ingredients to shopping" })).toBeEnabled()
    expect(screen.queryByRole("button", { name: "Plan Added" })).not.toBeInTheDocument()
  })

  it("offers a direct route to Recipes when the planner is empty", () => {
    currentRecipes = []
    currentWeeklyPlan = weeklyPlanFixture()
    currentWeeklyPlanRecipes = []

    render(<MealPlanner />)

    fireEvent.click(screen.getByRole("button", { name: "Go to Recipes" }))

    expect(routerPush).toHaveBeenCalledWith("/recipes")
  })

  it("disables repeat taps on the mobile card action and returns to a neutral state when nothing new is added", async () => {
    setDesktopMatchMedia(false)
    const pendingAdd = deferred<{ added: number; merged: number }>()
    addToShoppingListMutateAsync.mockReturnValueOnce(pendingAdd.promise)

    render(<MealPlanner />)

    const addToCartButton = screen.getByRole("button", { name: "Add Planner Recipe ingredients to Shopping" })
    fireEvent.click(addToCartButton)
    expect(addToShoppingListMutateAsync).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Add selected ingredients' }))

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add Planner Recipe ingredients to Shopping" })).toBeDisabled()
    })

    fireEvent.click(screen.getByRole("button", { name: "Add Planner Recipe ingredients to Shopping" }))
    expect(addToShoppingListMutateAsync).toHaveBeenCalledTimes(1)

    await act(async () => {
      pendingAdd.resolve({
        added: 0,
        merged: 2,
      })
      await pendingAdd.promise
    })

    await waitFor(() => {
      expect(undoToastShow).toHaveBeenCalledWith({
        message: 'Merged 2 shopping items from "Planner Recipe" with items already on the shopping list',
        duration: 4000,
      })
    })

    expect(screen.getByRole("button", { name: "Add Planner Recipe ingredients to Shopping" })).toBeEnabled()
  })

  it.each([true, false])("keeps the Shopping trigger enabled during success feedback (desktop=%s)", async (desktop) => {
    setDesktopMatchMedia(desktop)
    addToShoppingListMutateAsync.mockResolvedValueOnce({ added: 1, merged: 0 })
    render(<MealPlanner />)
    const trigger = screen.getByRole("button", { name: "Add Planner Recipe ingredients to Shopping" })
    fireEvent.click(trigger)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add selected ingredients' }))
    })
    expect(undoToastShow).toHaveBeenCalled()
    expect(trigger).toBeEnabled()
  })

  it("opens planned recipes on the canonical full-page route", () => {
    render(<MealPlanner />)

    const recipeTitles = screen.getAllByText("Planner Recipe")
    const recipeCard = recipeTitles[0].closest('button')
    expect(recipeCard).not.toBeNull()
    fireEvent.click(recipeCard!)

    expect(routerPush).toHaveBeenCalledOnce()
    expect(routerPush).toHaveBeenCalledWith(
      "/recipes/recipe-1?from=planner"
    )
  })

  it("keeps one stable Add target on every day and separates meal actions from navigation", () => {
    render(<MealPlanner />)

    expect(screen.getAllByRole('button', { name: /^Add meal to / })).toHaveLength(7)
    expect(screen.getAllByRole('button', { name: 'Add meal' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Add meal for Tuesday' })).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Previous week' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Next week' })).toHaveLength(2)
    const title = screen.getByRole('button', { name: 'Planner Recipe' })
    expect(title.querySelector('button')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Swap Planner Recipe' }))
    expect(routerPush).not.toHaveBeenCalled()
  })

  it("initializes the selected planner week from route state", () => {
    render(<MealPlanner routeWeek="2026-08-10" />)

    expect(requestedWeekDate).toBe("2026-08-10")
  })

})
