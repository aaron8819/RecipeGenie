import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { performance as nodePerformance } from "node:perf_hooks"
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ShoppingListView } from "../shopping-list"
import { UndoToastProvider, useUndoToast } from "@/components/ui/undo-toast"
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query'
import type { ShoppingConfig, ShoppingItem, ShoppingList } from "@/types/database"

globalThis.React = React

// This suite exercises the pre-initialization list orchestration; the activated
// controls are covered through real authenticated Slice 7 browser workflows.
vi.mock('@/hooks/shopping/use-shopping-document', async importOriginal => ({
  ...await importOriginal<typeof import('@/hooks/shopping/use-shopping-document')>(),
  useOrganizeShopping: () => ({ mutateAsync: vi.fn() }),
  useShoppingDocumentState: () => ({ data: undefined }),
  useShoppingFoundationCommand: () => {
    const toast = useUndoToast()
    return useMutation({
      mutationFn: restoreChecksMutation,
      onError: (error: Error) => toast.show({ message: error.message }),
    })
  },
}))

type ResolveFn = () => void

type CheckIntent = {
  rowRef: string
  checked: boolean
}

type PendingCheckMutation = {
  intent: CheckIntent
  resolve: (intent: CheckIntent) => void
  reject: (error: Error) => void
}

const shoppingListeners = new Set<() => void>()
const removeItemMutate = vi.fn()
const removeRecipeItemsMutate = vi.fn<
  (recipe: { recipeId?: string; recipeName: string }) => void
>()
const clearListMutate = vi.fn()
const restoreChecksMutation = vi.fn()
const restoreContentMutate = vi.fn()
let removedRecipeRows: ShoppingItem[] = []
let clearedList: ShoppingList | null = null
const moveToListMutate = vi.fn<
  (item: ShoppingItem, options?: { onSuccess?: () => void; onError?: () => void }) => void
>()
const moveExcludedMutate = vi.fn<
  (item: ShoppingItem, options?: { onSuccess?: () => void; onError?: () => void }) => void
>()
const addShoppingItemMutateAsync = vi.fn<(args: { itemName: string }) => Promise<unknown>>()
const updateShoppingItemMutateAsync = vi.fn<
  (args: { item: ShoppingItem; updates: { itemName: string; amount?: number | null; unit?: string } }) => Promise<unknown>
>()
const addToPantryAndRemoveMutate = vi.fn<
  (item: ShoppingItem, options?: { onSuccess?: (data: { wasAdded: boolean }) => void; onSettled?: () => void }) => void
>()
const reorderShoppingMutateAsync = vi.fn()
const checkOffMutateAsync = vi.fn<
  (intent: CheckIntent) => Promise<CheckIntent>
>()
const pendingCheckMutations: PendingCheckMutation[] = []
let dndOnDragStart: ((event: { active: { id: string } }) => void) | null = null
let dndOnDragEnd: ((event: {
  active: { id: string }
  over: { id: string } | null
}) => Promise<void>) | null = null
const bulkMutationEvents: string[] = []
const bulkMutationResolvers: ResolveFn[] = []
const bulkMutationRejectors: ResolveFn[] = []
const moveExcludedResolvers: ResolveFn[] = []
const originalConsoleError = console.error
const routerPush = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: routerPush,
    replace: vi.fn(),
    back: vi.fn(),
  }),
}))

let currentSelections: { recipeId: string; recipeName: string; label: string; selectedServings: number }[] = []
let currentReadState: Record<string, unknown> = {}
let currentShoppingList: ShoppingList
let currentConfig: ShoppingConfig
let consoleErrorSpy: ReturnType<typeof vi.spyOn>

function notifyShoppingListeners() {
  shoppingListeners.forEach((listener) => listener())
}

function setShoppingList(next: ShoppingList) {
  currentShoppingList = next
  notifyShoppingListeners()
}

function subscribeShoppingList(listener: () => void) {
  shoppingListeners.add(listener)
  return () => {
    shoppingListeners.delete(listener)
  }
}

function updateShoppingList(updater: (prev: ShoppingList) => ShoppingList) {
  setShoppingList(updater(currentShoppingList))
}

function cloneList(list: ShoppingList): ShoppingList {
  return {
    ...list,
    items: [...list.items],
    already_have: [...list.already_have],
    excluded: [...list.excluded],
    source_recipes: [...(list.source_recipes || [])],
  }
}

function insertEntriesAtIndices(currentItems: ShoppingItem[], entries: Array<{ index: number; item: ShoppingItem }>) {
  const nextItems = [...currentItems]
  for (const entry of [...entries].sort((a, b) => a.index - b.index)) {
    nextItems.splice(Math.min(entry.index, nextItems.length), 0, entry.item)
  }
  return nextItems
}

function makeItem(item: string, overrides: Partial<ShoppingItem> = {}): ShoppingItem {
  const suppliedRowId = overrides.rowId || `manual:${item}`
  const rowId = suppliedRowId.startsWith("manual:") || suppliedRowId.startsWith("derived:")
    ? suppliedRowId
    : `manual:${suppliedRowId}`
  return {
    item,
    amount: 1,
    unit: "",
    categoryKey: "produce",
    categoryOrder: 1,
    sources: [{ recipeName: "Manual" }],
    checked: false,
    ...overrides,
    rowId,
  }
}

function makeList(overrides: Partial<ShoppingList> = {}): ShoppingList {
  return {
    user_id: "user-1",
    items: [],
    already_have: [],
    excluded: [],
    source_recipes: [],
    scale: 1,
    total_servings: 4,
    custom_order: false,
    generated_at: "2026-03-07T00:00:00.000Z",
    ...overrides,
  }
}

function makeConfig(overrides: Partial<ShoppingConfig> = {}): ShoppingConfig {
  return {
    category_overrides: {},
    custom_categories: [],
    category_order: null,
    exclude_salt_variants: false,
    exclude_black_pepper_variants: false,
    excluded_keywords: [],
    ...overrides,
  }
}

function renderShoppingList() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  return render(
    <div data-testid="shopping-route">
      <UndoToastProvider>
        <ShoppingListView />
      </UndoToastProvider>
    </div>,
    { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> }
  )
}

function expectCategoryExpanded(categoryKey: string, expanded: boolean) {
  const section = screen.queryByTestId(`shopping-category-${categoryKey}`)
  if (!section) { expect(expanded).toBe(false); return; }
  const header = section.querySelector('[role="button"][aria-expanded]')
  expect(header).toHaveAttribute("aria-expanded", String(expanded))
}

function toggleCategory(categoryKey: string) {
  const section = screen.getByTestId(`shopping-category-${categoryKey}`)
  const label = section.querySelector('[role="button"][aria-expanded="true"]')
    ? /^Collapse .* category$/
    : /^Expand .* category$/
  fireEvent.click(within(section).getByRole("button", { name: label }))
}

function openRecipes() {
  fireEvent.click(screen.getByRole('button', { name: /^\d+ recipes/ }));
}
function requestClear() {
  fireEvent.pointerDown(screen.getByRole('button', { name: 'List actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Clear list' }));
}
function chooseRowAction(name: string, rowIndex = 0) {
  fireEvent.pointerDown(
    screen.getAllByRole("button", { name: /^Actions for / })[rowIndex]
  )
  fireEvent.click(screen.getByRole("menuitem", { name }))
}

function getItemCheckbox(itemName: string) {
  const row = screen.getByText(itemName).closest('[data-testid="shopping-item-row"]')
  if (!row) throw new Error(`Shopping row not found for ${itemName}`)
  return within(row as HTMLElement).getByRole("button", {
    name: `Check off ${itemName}`,
  })
}

async function resolveNextCheckMutation() {
  const pending = pendingCheckMutations.shift()
  if (!pending) throw new Error("No pending check mutation to resolve")

  await act(async () => {
    updateShoppingList((list) => ({
      ...list,
      items: list.items.map((item) =>
        item.rowId === pending.intent.rowRef
          ? { ...item, checked: pending.intent.checked }
          : item
      ),
    }))
    pending.resolve(pending.intent)
    await Promise.resolve()
  })
}

async function rejectNextCheckMutation() {
  const pending = pendingCheckMutations.shift()
  if (!pending) throw new Error("No pending check mutation to reject")

  await act(async () => {
    pending.reject(new Error("write failed"))
    await Promise.resolve()
  })
}

function setMobileViewport() {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: 390,
  })

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("max-width") ? true : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

function resolveNextBulkMutation() {
  const resolve = bulkMutationResolvers.shift()
  if (!resolve) {
    throw new Error("No pending bulk mutation to resolve")
  }
  act(() => {
    resolve()
  })
}

function resolveNextExcludedMove() {
  const resolve = moveExcludedResolvers.shift()
  if (!resolve) {
    throw new Error("No pending excluded move to resolve")
  }
  act(() => {
    resolve()
  })
}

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
  DndContext: ({ children, onDragEnd, onDragStart }: {
    children: React.ReactNode
    onDragStart: typeof dndOnDragStart
    onDragEnd: typeof dndOnDragEnd
  }) => {
    dndOnDragStart = onDragStart
    dndOnDragEnd = onDragEnd
    return <>{children}</>
  },
  DragOverlay: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  KeyboardSensor: function KeyboardSensor() {
    return null
  },
  MouseSensor: function MouseSensor() {
    return null
  },
  TouchSensor: function TouchSensor() {
    return null
  },
  closestCenter: {},
  useSensor: () => ({}),
  useSensors: () => [],
  useDndMonitor: () => {},
}))

vi.mock("@dnd-kit/sortable", () => ({
  SortableContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  sortableKeyboardCoordinates: () => ({}),
  useSortable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: () => {},
    transform: null,
    transition: undefined,
    isDragging: false,
  }),
  verticalListSortingStrategy: {},
}))

vi.mock("@dnd-kit/utilities", () => ({
  CSS: {
    Transform: {
      toString: () => "",
    },
  },
}))

vi.mock("@/components/shopping/shopping-settings-modal", () => ({
  ShoppingSettingsModal: () => null,
}))

vi.mock("@/hooks/use-recipes", () => ({
  useRecipes: () => ({ data: [] }),
}))

vi.mock("@/hooks/use-shopping", () => ({
  SHOPPING_CLEAR_UNDO_UNAVAILABLE: 'Undo is available for 10 minutes unless content changes or a source is deleted.',
  useShoppingList: () => ({
    data: useSyncExternalStore(subscribeShoppingList, () => currentShoppingList),
    selections: currentSelections,
    ...currentReadState,
    isLoading: false,
    isFetching: false,
  }),
  useShoppingConfig: () => ({
    data: currentConfig,
  }),
  useUpdateShoppingConfig: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useAddShoppingItem: () => ({
    mutateAsync: addShoppingItemMutateAsync,
    isPending: false,
  }),
  useUpdateShoppingItem: () => ({
    mutateAsync: updateShoppingItemMutateAsync,
    isPending: false,
  }),
  useRemoveShoppingItem: () => ({
    mutate: removeItemMutate,
    isPending: false,
  }),
  useRestoreShoppingItem: () => ({
    mutate: (item: ShoppingItem) => updateShoppingList((list) => ({
      ...list,
      items: [...list.items, item],
    })),
    isPending: false,
  }),
  useRemoveRecipeItems: () => ({
    mutate: removeRecipeItemsMutate,
    mutateAsync: vi.fn(async (recipe: { recipeId?: string; recipeName: string }) =>
      removeRecipeItemsMutate(recipe)
    ),
    isPending: false,
  }),
  useRestoreRecipeItems: () => ({
    mutate: () => updateShoppingList((list) => ({ ...list, items: [...list.items, ...removedRecipeRows] })),
    isPending: false,
  }),
  useClearShoppingList: () => ({
    mutate: clearListMutate,
    mutateAsync: vi.fn(async () => clearListMutate()),
    isPending: false,
  }),
  useRestoreShoppingContent: () => ({
    mutate: restoreContentMutate,
    isPending: false,
  }),
  useCheckOffItem: () => ({
    mutateAsync: checkOffMutateAsync,
    isPending: false,
  }),
  useBulkCheckOff: () => ({
    mutateAsync: ({ items, checked }: { items: ShoppingItem[]; checked: boolean }) => new Promise((resolve, reject) => {
      bulkMutationEvents.push("mutate")
      bulkMutationResolvers.push(() => {
        bulkMutationEvents.push("resolve")
        updateShoppingList(prev => ({
          ...prev,
          items: prev.items.map(row => items.some(target => target.rowId === row.rowId)
            ? { ...row, checked }
            : row),
        }))
        resolve({ count: items.length, undo: { revision: 2, rows: items } })
      })
      bulkMutationRejectors.push(() => reject(new Error("Bulk save failed")))
    }),
  }),
  useMoveToShoppingList: () => ({
    mutate: moveToListMutate,
    isPending: false,
  }),
  useMoveExcludedToShoppingList: () => {
    return {
      isPending: false,
      mutate: moveExcludedMutate,
    }
  },
  useReorderShoppingList: () => ({
    mutateAsync: reorderShoppingMutateAsync,
    isPending: false,
  }),
  useUpdateItemCategory: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useAddToPantryAndRemove: () => ({
    mutate: addToPantryAndRemoveMutate,
    isPending: false,
  }),
  useShoppingPendingActions: ({
    removeItemCommit,
    removeRecipeCommit,
    clearListCommit,
  }: {
    removeItemCommit: { mutateAsync: (rowId: string) => Promise<unknown> }
    removeRecipeCommit: {
      mutateAsync: (recipe: { recipeId?: string; recipeName: string }) => Promise<unknown>
    }
    clearListCommit: { mutateAsync: () => Promise<unknown> }
  }) => {
    const undoToast = useUndoToast()
    const [queue, setQueue] = useState<
      Array<{
        id: string
        message: string
        commit: () => Promise<unknown>
        rollback: () => void
      }>
    >([])
    const queueRef = useRef(queue)
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const activeToastIdRef = useRef<string | null>(null)
    const nextIdRef = useRef(0)
    const resolvingIdsRef = useRef<Set<string>>(new Set())

    useEffect(() => {
      queueRef.current = queue
    }, [queue])

    const resolveAction = useCallback(async (actionId: string, resolution: "undo" | "commit") => {
      const action = queueRef.current.find((candidate) => candidate.id === actionId)
      if (!action) return
      if (resolvingIdsRef.current.has(actionId)) return
      resolvingIdsRef.current.add(actionId)

      if (queueRef.current[0]?.id === actionId && timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }

      if (resolution === "undo") {
        action.rollback()
      } else {
        await action.commit()
      }

      activeToastIdRef.current = null
      setQueue((current) => current.filter((candidate) => candidate.id !== actionId))
      resolvingIdsRef.current.delete(actionId)
    }, [])

    useEffect(() => {
      const activeAction = queue[0]
      if (!activeAction) {
        activeToastIdRef.current = null
        if (timerRef.current) {
          clearTimeout(timerRef.current)
          timerRef.current = null
        }
        return
      }

      if (activeToastIdRef.current === activeAction.id) {
        return
      }

      activeToastIdRef.current = activeAction.id
      if (timerRef.current) {
        clearTimeout(timerRef.current)
      }

      timerRef.current = setTimeout(() => {
        void resolveAction(activeAction.id, "commit")
      }, 5000)

      undoToast.show({
        message: activeAction.message,
        duration: 5000,
        onUndo: () => {
          void resolveAction(activeAction.id, "undo")
        },
        onDismiss: () => {
          void resolveAction(activeAction.id, "commit")
        },
        onExpire: () => {
          void resolveAction(activeAction.id, "commit")
        },
      })
    }, [queue, resolveAction, undoToast])

    return {
      enqueueRemoveItem: (item: ShoppingItem) => {
        const rowId = item.rowId!
        const removed = currentShoppingList.items.flatMap((item, index) =>
          item.rowId === rowId ? [{ index, item }] : []
        )
        updateShoppingList((prev) => ({
          ...prev,
          items: prev.items.filter((candidate) => candidate.rowId !== rowId),
        }))
        if (removed.length === 0) return

        setQueue((current) => [
          ...current,
          {
            id: `remove-item-${nextIdRef.current++}`,
            message: `"${item.item}" removed from list`,
            commit: () => removeItemCommit.mutateAsync(rowId),
            rollback: () => {
              updateShoppingList((prev) => ({
                ...prev,
                items: insertEntriesAtIndices(
                  prev.items.filter((candidate) => candidate.rowId !== rowId),
                  removed
                ),
              }))
            },
          },
        ])
      },
      enqueueRemoveRecipe: (recipe: { recipeId?: string; recipeName: string }) => {
        setQueue((current) => [
          ...current,
          {
            id: `remove-recipe-${nextIdRef.current++}`,
            message: `Items from "${recipe.recipeName}" removed`,
            commit: () => removeRecipeCommit.mutateAsync(recipe),
            rollback: () => undefined,
          },
        ])
      },
      enqueueClearList: () => {
        const previousList = cloneList(currentShoppingList)
        updateShoppingList((prev) => ({
          ...prev,
          items: [],
          already_have: [],
          excluded: [],
          source_recipes: [],
          scale: 1,
          total_servings: 0,
          custom_order: false,
        }))
        setQueue((current) => [
          ...current,
          {
            id: `clear-list-${nextIdRef.current++}`,
            message: "Shopping list cleared",
            commit: () => clearListCommit.mutateAsync(),
            rollback: () => {
              setShoppingList(previousList)
            },
          },
        ])
      },
      pendingActionCount: queue.length,
      projectShoppingList: (shoppingList: ShoppingList | null | undefined) => shoppingList,
    }
  },
}))

  beforeEach(() => {
  vi.useFakeTimers()
  HTMLElement.prototype.scrollIntoView = vi.fn()
  window.scrollBy = vi.fn()
  vi.clearAllMocks()
  restoreChecksMutation.mockImplementation(async ({ mutation }) => {
    updateShoppingList(prev => ({ ...prev, items: prev.items.map(item =>
      mutation.rowRefs.includes(item.rowId) ? { ...item, checked: mutation.checked } : item
    ) }))
  })
  bulkMutationEvents.length = 0
  bulkMutationResolvers.length = 0
  bulkMutationRejectors.length = 0
  pendingCheckMutations.length = 0
  moveExcludedResolvers.length = 0
  dndOnDragEnd = null
  currentSelections = []
  currentReadState = {}
  currentConfig = makeConfig()
  currentShoppingList = makeList()
  consoleErrorSpy = vi.spyOn(console, "error").mockImplementation((message, ...args) => {
    const renderedMessage = [message, ...args]
      .map((part) => {
        if (typeof part === "string") return part
        if (part instanceof Error) return part.message
        try {
          return String(part)
        } catch {
          return ""
        }
      })
      .join(" ")

    if (
      renderedMessage.includes("not wrapped in act") ||
      renderedMessage.includes("Warning: An update to")
    ) {
      return
    }
    originalConsoleError(message, ...args)
  })

  removeItemMutate.mockImplementation((item: ShoppingItem, options?: { onSuccess?: (item: ShoppingItem) => void }) => {
    updateShoppingList((prev) => ({
      ...prev,
      items: prev.items.filter((candidate) => candidate.rowId !== item.rowId),
    }))
    options?.onSuccess?.(item)
  })

  removeRecipeItemsMutate.mockImplementation((recipe, options?: { onSuccess?: (value: { entry: object }) => void }) => {
    const recipeId = recipe.recipeId
    removedRecipeRows = currentShoppingList.items.filter(
      (item) => (item.sources || []).some((source) => source.recipeId === recipeId)
    )
    updateShoppingList((prev) => ({
      ...prev,
      items: prev.items.filter(
        (item) => !(item.sources || []).some((source) => source.recipeId === recipeId)
      ),
      already_have: prev.already_have.filter(
        (item) => !(item.sources || []).some((source) => source.recipeId === recipeId)
      ),
      excluded: prev.excluded.filter(
        (item) => !(item.sources || []).some((source) => source.recipeId === recipeId)
      ),
    }))
    options?.onSuccess?.({ entry: {} })
  })

  restoreContentMutate.mockImplementation(() => { if (clearedList) setShoppingList(clearedList) })
  clearListMutate.mockImplementation((_value?: unknown, options?: { onSuccess?: (value: object | null) => void }) => {
    clearedList = cloneList(currentShoppingList)
    updateShoppingList((prev) => ({
      ...prev,
      items: [],
      already_have: [],
      excluded: [],
      source_recipes: [],
      scale: 1,
      total_servings: 0,
      custom_order: false,
    }))
    options?.onSuccess?.({
      ownerUserId: 'user-1',
      postClearRevision: 8, undoAvailable: true,
      content: { recipeEntries: Object.fromEntries((clearedList.source_recipes || []).map((id) => [id, {}])) },
    })
  })

  moveToListMutate.mockImplementation((item: ShoppingItem, options) => {
    updateShoppingList((prev) => ({
      ...prev,
      already_have: prev.already_have.filter((alreadyHaveItem) => alreadyHaveItem.rowId !== item.rowId),
      items: [...prev.items, item],
    }))
    options?.onSuccess?.()
  })

  moveExcludedMutate.mockImplementation((item: ShoppingItem, options) => {
    updateShoppingList((prev) => ({
      ...prev,
      excluded: prev.excluded.filter((excludedItem) => excludedItem.rowId !== item.rowId),
      items: [...prev.items, item],
    }))
    options?.onSuccess?.()
    moveExcludedResolvers.push(() => undefined)
  })

  addToPantryAndRemoveMutate.mockImplementation((item: ShoppingItem, options) => {
    updateShoppingList((prev) => ({
      ...prev,
      items: prev.items.filter((shoppingItem) => shoppingItem.rowId !== item.rowId),
      already_have: [...prev.already_have, item],
    }))
    options?.onSuccess?.({ wasAdded: true })
    options?.onSettled?.()
  })
  addShoppingItemMutateAsync.mockResolvedValue({ rowId: "row-new-item" })
  updateShoppingItemMutateAsync.mockImplementation(async ({ item, updates }) => {
    updateShoppingList((prev) => ({
      ...prev,
      items: prev.items.map((candidate) =>
        candidate.rowId === item.rowId
          ? {
              ...candidate,
              item: updates.itemName.toLowerCase().trim(),
              amount: updates.amount ?? null,
              unit: updates.unit || "",
            }
          : candidate
      ),
    }))
    return { rowId: item.rowId }
  })
  checkOffMutateAsync.mockImplementation((intent) => new Promise(
    (resolve, reject) => pendingCheckMutations.push({ intent, resolve, reject })
  ))

  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 0))
  vi.stubGlobal("cancelAnimationFrame", vi.fn())

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches: true,
      media: "(min-width: 768px)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
})

afterEach(() => {
  act(() => {
    vi.runOnlyPendingTimers()
  })
  vi.useRealTimers()
  vi.unstubAllGlobals()
  consoleErrorSpy.mockRestore()
})

describe("ShoppingListView orchestration", () => {
  it("uses identical content-derived defaults on desktop and mobile, including more than three active categories", () => {
    currentShoppingList = makeList({
      items: [
        makeItem("apples", { rowId: "row-apples", categoryKey: "produce" }),
        makeItem("ham", { rowId: "row-ham", categoryKey: "deli" }),
        makeItem("bread", { rowId: "row-bread", categoryKey: "bakery" }),
        makeItem("chicken", { rowId: "row-chicken", categoryKey: "protein" }),
        makeItem("milk", { rowId: "row-milk", categoryKey: "dairy" }),
        makeItem("completed", { rowId: "row-completed", categoryKey: "pantry", checked: true }),
      ],
    })

    const desktop = renderShoppingList()
    for (const key of ["produce", "deli", "bakery", "protein", "dairy"]) {
      expectCategoryExpanded(key, true)
    }
    expectCategoryExpanded("pantry", true)
    desktop.unmount()

    setMobileViewport()
    renderShoppingList()
    for (const key of ["produce", "deli", "bakery", "protein", "dairy"]) {
      expectCategoryExpanded(key, true)
    }
    expectCategoryExpanded("pantry", true)
  })

  it("preserves manual intent across rerenders, category reordering, and unrelated changes", () => {
    currentShoppingList = makeList({
      items: [
        makeItem("apples", { rowId: "row-apples", categoryKey: "produce" }),
        makeItem("milk", { rowId: "row-milk", categoryKey: "dairy" }),
      ],
    })
    currentConfig = makeConfig({ category_order: ["produce", "dairy"] })

    const view = renderShoppingList()
    toggleCategory("produce")
    expectCategoryExpanded("produce", false)

    act(() => {
      currentConfig = makeConfig({ category_order: ["dairy", "produce"] })
      updateShoppingList((list) => ({ ...list, items: [list.items[1], list.items[0]] }))
    })
    view.rerender(
      <div data-testid="shopping-route">
        <UndoToastProvider><ShoppingListView /></UndoToastProvider>
      </div>
    )

    expectCategoryExpanded("produce", false)
    act(() => {
      updateShoppingList((list) => ({
        ...list,
        items: list.items.filter((candidate) => candidate.rowId !== "row-milk"),
      }))
    })
    expectCategoryExpanded("produce", false)
  })

  it("reopens a manually collapsed category when a new unchecked row enters", () => {
    currentShoppingList = makeList({ items: [makeItem("apples", { rowId: "row-apples" })] })
    renderShoppingList()
    toggleCategory("produce")
    expectCategoryExpanded("produce", false)

    act(() => {
      updateShoppingList((list) => ({
        ...list,
        items: [...list.items, makeItem("carrots", { rowId: "row-carrots" })],
      }))
    })

    expectCategoryExpanded("produce", true)
    expect(screen.getByText("carrots")).toBeInTheDocument()
  })

  it("keeps the last completed row visible and tappable in its category", async () => {
    currentShoppingList = makeList({ items: [makeItem('apples')] })
    renderShoppingList()
    const checkbox = getItemCheckbox('apples')
    checkbox.focus()
    fireEvent.click(checkbox)
    expect(getItemCheckbox('apples')).toBe(checkbox)
    await resolveNextCheckMutation()
    expect(getItemCheckbox('apples')).toBe(checkbox)
    expect(checkbox).toHaveFocus()
    expect(checkbox).toHaveAttribute('aria-pressed', 'true')
    expectCategoryExpanded('produce', true)
    expect(within(screen.getByTestId('shopping-category-produce')).getByText('Done')).toBeVisible()
  })

  it("deletes intent when a category empties and recomputes defaults after undo or repopulation", () => {
    currentShoppingList = makeList({ items: [makeItem("apples", { rowId: "row-apples" })] })
    renderShoppingList()
    toggleCategory("produce")

    act(() => setShoppingList(makeList()))
    expect(screen.queryByTestId("shopping-category-produce")).not.toBeInTheDocument()

    act(() => setShoppingList(makeList({ items: [makeItem("apples", { rowId: "row-apples" })] })))
    expectCategoryExpanded("produce", true)
  })

  it("supports custom category defaults and keeps intent while switching Shop and Manage modes", () => {
    currentConfig = makeConfig({
      custom_categories: [{ id: "farmers-market", name: "Farmers Market", order: 10 }],
    })
    currentShoppingList = makeList({
      items: [makeItem("local honey", { rowId: "row-honey", categoryKey: "custom_farmers-market" })],
    })
    renderShoppingList()
    expectCategoryExpanded("custom_farmers-market", true)
    toggleCategory("custom_farmers-market")

    fireEvent.pointerDown(screen.getByRole("button", { name: "Organize" }))
    fireEvent.click(screen.getByRole("menuitem", { name: "Enter Manage Mode" }))
    expectCategoryExpanded("custom_farmers-market", false)

    fireEvent.pointerDown(screen.getByRole("button", { name: "Organize" }))
    fireEvent.click(screen.getByRole("menuitem", { name: "Exit Manage Mode" }))
    expectCategoryExpanded("custom_farmers-market", false)
  })

  it("resets intent on remount", () => {
    currentShoppingList = makeList({ items: [makeItem("apples", { rowId: "row-apples" })] })
    const first = renderShoppingList()
    toggleCategory("produce")
    expectCategoryExpanded("produce", false)
    first.unmount()

    renderShoppingList()
    expectCategoryExpanded("produce", true)
  })

  it("reveals quick mobile pantry correction actions with a swipe and restores the same row", () => {
    setMobileViewport()
    currentShoppingList = makeList({
      items: [makeItem("garlic", { rowId: "row-garlic-clove" })],
    })

    renderShoppingList()

    const row = screen.getByTestId("shopping-row-manual:row-garlic-clove")

    act(() => {
      fireEvent.touchStart(row, {
        touches: [{ clientX: 280, clientY: 40 }],
      })
      fireEvent.touchMove(row, {
        touches: [{ clientX: 160, clientY: 42 }],
      })
      fireEvent.touchEnd(row)
    })

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /^Add .* to pantry$/ }))
    })

    expect(addToPantryAndRemoveMutate).toHaveBeenCalledWith(
      expect.objectContaining({ rowId: "manual:row-garlic-clove" }),
      expect.any(Object)
    )
    expect(currentShoppingList.items.map((item) => item.rowId)).toEqual([])
    expect(currentShoppingList.already_have.map((item) => item.rowId)).toEqual(["manual:row-garlic-clove"])
    expect(screen.getAllByText("In Pantry").length).toBeGreaterThan(0)
    expect(screen.getByRole("alert")).toHaveTextContent('Moved "garlic" to pantry')
  })

  it("starts in shopping mode and only reveals reorder controls after entering manage mode", async () => {
    currentShoppingList = makeList({
      items: [makeItem("apples"), makeItem("bananas")],
    })

    renderShoppingList()

    expect(screen.queryByRole("button", { name: /^Reorder / })).not.toBeInTheDocument()
    expect(screen.queryByText("Manage Mode")).not.toBeInTheDocument()

    act(() => {
      fireEvent.pointerDown(screen.getByRole("button", { name: "Organize" }))
    })
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Enter Manage Mode" }))
    })

    expect(screen.getByText("Manage Mode")).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: /^Reorder / }).length).toBeGreaterThan(0)

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Done" }))
    })

    expect(screen.queryByText("Manage Mode")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /^Reorder / })).not.toBeInTheDocument()
  })

  it("routes mouse, touch, and keyboard drops through one reusable reorder intent", async () => {
    const apple = makeItem("apples", {
      rowId: "manual:apple",
      orderingKey: "apple",
      categoryKey: "produce",
    })
    const milk = makeItem("milk", {
      rowId: "manual:milk",
      orderingKey: "milk",
      categoryKey: "dairy",
      categoryOrder: 5,
    })
    currentShoppingList = makeList({ items: [apple, milk] })
    renderShoppingList()

    fireEvent.pointerDown(screen.getByRole("button", { name: "Organize" }))
    fireEvent.click(screen.getByRole("menuitem", { name: "Enter Manage Mode" }))
    expect(dndOnDragEnd).not.toBeNull()

    await act(async () => {
      dndOnDragStart?.({ active: { id: "manual:apple" } })
      await dndOnDragEnd?.({
        active: { id: "manual:apple" },
        over: { id: "manual:milk" },
      })
    })

    expect(reorderShoppingMutateAsync).toHaveBeenCalledWith({
      items: [apple, milk],
      draggedItem: apple,
      targetItem: milk,
      placement: "after",
    })
  })

  it("keeps collapsed recipe context after the ingredient categories on mobile", () => {
    setMobileViewport()
    currentSelections = [{ recipeId: 'stew', recipeName: 'Stew', label: 'Stew', selectedServings: 4 }]
    renderShoppingList()
    expect(screen.queryByTestId('shopping-recipe-context')).not.toBeInTheDocument()
    openRecipes()
    expect(screen.getByRole('dialog')).toHaveTextContent('Recipes in list')
    expect(screen.getByRole('button', { name: 'Remove all items from Stew' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it("keeps desktop recipe context expanded in the secondary sidebar", () => {
    currentSelections = [{ recipeId: 'stew', recipeName: 'Stew', label: 'Stew', selectedServings: 4 }]
    renderShoppingList()
    openRecipes()
    expect(screen.getByTestId('shopping-recipe-context')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove all items from Stew' })).toBeInTheDocument()
  })

  it("keeps checked rows in aisle order without duplicates", () => {
    currentShoppingList = makeList({ items: [
      makeItem('apples', { checked: true }),
      makeItem('bananas'),
      makeItem('carrots'),
    ] })
    renderShoppingList()
    expect(screen.getAllByTestId('shopping-item-row').map(row => row.textContent)).toEqual([
      expect.stringContaining('apples'), expect.stringContaining('bananas'), expect.stringContaining('carrots'),
    ])
  })

  it("keeps the trip and checkoffs when switching store mode on and off", async () => {
    setMobileViewport()
    currentShoppingList = makeList({ items: [makeItem("apples"), makeItem("milk")] })
    renderShoppingList()
    fireEvent.click(screen.getByRole("button", { name: "Store mode" }))
    const progress = screen.getByRole("progressbar", { name: "Items in cart" })
    expect(progress).toHaveAttribute("max", "2")
    fireEvent.click(getItemCheckbox("apples"))
    await resolveNextCheckMutation()
    expect(progress).toHaveAttribute("value", "1")
    expect(progress).toHaveAttribute("aria-valuetext", "1 of 2 in cart")
    fireEvent.click(screen.getByRole("button", { name: "Exit store mode" }))
    expect(screen.getByRole("button", { name: "Store mode" })).toBeVisible()
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1")
    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "true")
  })
  it("keeps settled items in the cart and checks only the remaining aisle in store mode", async () => {
    setMobileViewport()
    currentShoppingList = makeList({ items: [
      makeItem("apples"), makeItem("banana", { checked: true }),
      makeItem("milk", { categoryKey: "dairy" }),
    ] })
    renderShoppingList()
    fireEvent.click(screen.getByRole("button", { name: "Store mode" }))
    expect(getItemCheckbox("banana")).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(screen.getAllByRole("button", { name: "Hide 1 done" })[0])
    expect(screen.queryByText("banana")).not.toBeInTheDocument()
    const apples = getItemCheckbox("apples")
    const bulk = screen.getByRole("button", { name: "Check remaining items in Fresh Produce (1)" })
    expect(bulk).toHaveTextContent("Check all")
    fireEvent.click(bulk)
    await act(async () => { resolveNextBulkMutation() })
    expect(getItemCheckbox("apples")).toBe(apples)
    expect(apples).toHaveAttribute("aria-pressed", "true")
    expect(getItemCheckbox("milk")).toHaveAttribute("aria-pressed", "false")
    expect(screen.queryByRole("button", { name: "Finish shopping" })).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole("button", { name: "Show 1 done" })[0])
    expect(getItemCheckbox("banana")).toHaveAttribute("aria-pressed", "true")
    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "true")
  })

  it("asks before finishing even an all-manual trip and offers the committed Undo", () => {
    currentShoppingList = makeList({ items: [makeItem("milk", { checked: true })] })
    renderShoppingList()
    fireEvent.click(screen.getByRole("button", { name: "Store mode" }))
    fireEvent.click(screen.getByRole("button", { name: "Finish shopping" }))
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Done shopping?")
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(clearListMutate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Finish shopping" }))
    fireEvent.click(screen.getByRole("button", { name: "Clear list" }))
    expect(clearListMutate).toHaveBeenCalledTimes(1)
    expect(screen.getByText("Your shopping list is clear")).toBeVisible()
    expect(screen.queryByRole("button", { name: "Exit store mode" })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    expect(restoreContentMutate).toHaveBeenCalledTimes(1)
  })

  it("hides settled checks only on request and keeps later checkoffs visible", async () => {
    currentShoppingList = makeList({ items: [
      makeItem('apples'), makeItem('bananas', { checked: true }),
      makeItem('milk', { checked: true, categoryKey: 'dairy' }),
    ] })
    renderShoppingList()
    fireEvent.click(screen.getAllByRole('button', { name: 'Hide 2 done' })[0])
    expect(screen.queryByTestId('shopping-category-dairy')).not.toBeInTheDocument()
    expect(screen.queryByText('bananas')).not.toBeInTheDocument()
    fireEvent.click(getItemCheckbox('apples'))
    await resolveNextCheckMutation()
    expect(getItemCheckbox('apples')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getAllByRole('button', { name: 'Show 2 done' })[0])
    expect(getItemCheckbox('bananas')).toBeInTheDocument()
    expect(getItemCheckbox('milk')).toBeInTheDocument()
  })

  it("keeps a previously hidden row visible after an Organize uncheck and a new check", async () => {
    currentShoppingList = makeList({ items: [
      makeItem('apples', { checked: true }), makeItem('bananas', { checked: true }),
    ] })
    renderShoppingList()
    fireEvent.click(screen.getAllByRole('button', { name: 'Hide 2 done' })[0])
    expect(screen.queryByText('apples')).not.toBeInTheDocument()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Organize' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Enter Manage Mode' }))
    fireEvent.click(getItemCheckbox('apples'))
    await resolveNextCheckMutation()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    const checkbox = getItemCheckbox('apples')
    expect(checkbox).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(checkbox)
    await resolveNextCheckMutation()
    expect(getItemCheckbox('apples')).toBe(checkbox)
    expect(checkbox).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('bananas')).not.toBeInTheDocument()
  })

  it("uses progress jump chips to reopen and scroll to an active category", () => {
    setMobileViewport()
    vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
      callback(0)
      return 0
    }))

    currentShoppingList = makeList({
      items: [
        makeItem("apples", { rowId: "row-apples", checked: false, categoryKey: "produce", categoryOrder: 1 }),
        makeItem("rice", { rowId: "row-rice", checked: false, categoryKey: "pantry", categoryOrder: 6 }),
      ],
    })

    renderShoppingList()

    const pantrySection = screen.getByTestId("shopping-category-pantry")
    const scrollIntoView = vi.fn()
    Object.defineProperty(pantrySection, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    })

    fireEvent.click(screen.getAllByRole("button", { name: /^Collapse .* category$/ })[1])
    expect(screen.queryByText("rice")).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText("Jump to"), { target: { value: "pantry" } })

    expect(screen.getByText("rice")).toBeInTheDocument()
    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: "auto",
      block: "start",
    })
  })

  it("checks a row visually before persistence resolves", () => {
    currentShoppingList = makeList({ items: [makeItem("apples")] })
    renderShoppingList()

    fireEvent.click(getItemCheckbox("apples"))

    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "true")
    expect(getItemCheckbox("apples")).toHaveAttribute("aria-busy", "true")
    expect(getItemCheckbox("apples")).not.toBeDisabled()
    expect(checkOffMutateAsync).toHaveBeenCalledWith({
      rowRef: "manual:apples",
      checked: true,
    })
    expect(pendingCheckMutations).toHaveLength(1)
  })

  it("unchecks a row visually before persistence resolves", () => {
    currentShoppingList = makeList({
      items: [makeItem("apples", { checked: true })],
    })
    renderShoppingList()

    fireEvent.click(getItemCheckbox("apples"))

    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "false")
    expect(getItemCheckbox("apples")).toHaveAttribute("aria-busy", "true")
    expect(checkOffMutateAsync).toHaveBeenCalledWith({
      rowRef: "manual:apples",
      checked: false,
    })
  })

  it("accepts rapid toggles on different rows while earlier writes are unresolved", async () => {
    currentShoppingList = makeList({
      items: [makeItem("apples"), makeItem("bananas"), makeItem("carrots")],
    })
    renderShoppingList()

    fireEvent.click(getItemCheckbox("apples"))
    fireEvent.click(getItemCheckbox("bananas"))
    fireEvent.click(getItemCheckbox("carrots"))

    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "true")
    expect(getItemCheckbox("bananas")).toHaveAttribute("aria-pressed", "true")
    expect(getItemCheckbox("carrots")).toHaveAttribute("aria-pressed", "true")
    expect(pendingCheckMutations).toHaveLength(3)

    await resolveNextCheckMutation()
    await resolveNextCheckMutation()
    await resolveNextCheckMutation()

    for (const itemName of ["apples", "bananas", "carrots"]) {
      expect(getItemCheckbox(itemName)).toHaveAttribute("aria-pressed", "true")
      expect(getItemCheckbox(itemName)).not.toHaveAttribute("aria-busy")
    }
  })

  // Dense render + DOM queries took 22.14s under full-suite concurrency.
  // Bound this fixture workload separately; retain the global 15s timeout.
  it("keeps a 92-row list interactive while multiple writes are unresolved", () => {
    currentShoppingList = makeList({
      items: Array.from({ length: 92 }, (_, index) => makeItem(
        `benchmark item ${index}`,
        { rowId: `manual:benchmark-${index}` }
      )),
    })
    renderShoppingList()

    const durations = Array.from({ length: 12 }, (_, index) => {
      const checkbox = getItemCheckbox(`benchmark item ${index}`)
      const startedAt = nodePerformance.now()
      fireEvent.click(checkbox)
      expect(checkbox).toHaveAttribute("aria-pressed", "true")
      return nodePerformance.now() - startedAt
    })

    expect(pendingCheckMutations).toHaveLength(12)
    expect(screen.getAllByRole("button", { name: /^Check off /, pressed: true })).toHaveLength(12)

    if (process.env.RG_PERF_LOG === "1") {
      const sorted = [...durations].sort((left, right) => left - right)
      const mean = durations.reduce((total, duration) => total + duration, 0) /
        durations.length
      console.info(JSON.stringify({
        benchmark: "shopping-checkbox-92-row",
        samples: durations.length,
        meanMs: Number(mean.toFixed(3)),
        medianMs: Number(sorted[Math.floor(sorted.length / 2)].toFixed(3)),
        p95Ms: Number(sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(3)),
      }))
    }
  }, 30_000)

  it("keeps the newest same-row intent through an older successful write", async () => {
    currentShoppingList = makeList({ items: [makeItem("apples")] })
    renderShoppingList()

    fireEvent.click(getItemCheckbox("apples"))
    fireEvent.click(getItemCheckbox("apples"))

    expect(checkOffMutateAsync).toHaveBeenCalledTimes(1)
    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "false")

    await resolveNextCheckMutation()
    expect(checkOffMutateAsync.mock.calls.map(([intent]) => intent.checked))
      .toEqual([true, false])

    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "false")
    expect(getItemCheckbox("apples")).toHaveAttribute("aria-busy", "true")

    await resolveNextCheckMutation()

    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "false")
    expect(getItemCheckbox("apples")).not.toHaveAttribute("aria-busy")
  })

  it("keeps the newest same-row intent through an older failed write", async () => {
    currentShoppingList = makeList({ items: [makeItem("apples")] })
    renderShoppingList()

    fireEvent.click(getItemCheckbox("apples"))
    fireEvent.click(getItemCheckbox("apples"))

    await rejectNextCheckMutation()

    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "false")
    expect(getItemCheckbox("apples")).toHaveAttribute("aria-busy", "true")

    await resolveNextCheckMutation()

    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "false")
    expect(getItemCheckbox("apples")).not.toHaveAttribute("aria-busy")
  })

  it("rolls back a failed current intent and allows an immediate retry", async () => {
    currentShoppingList = makeList({ items: [makeItem("apples")] })
    renderShoppingList()

    fireEvent.click(getItemCheckbox("apples"))
    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "true")

    await rejectNextCheckMutation()

    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "false")
    expect(getItemCheckbox("apples")).not.toHaveAttribute("aria-busy")

    fireEvent.click(getItemCheckbox("apples"))

    expect(getItemCheckbox("apples")).toHaveAttribute("aria-pressed", "true")
    expect(checkOffMutateAsync).toHaveBeenCalledTimes(2)
  })

  it("shows one-row bulk checks immediately without confirmation until saved", async () => {
    currentShoppingList = makeList({ items: [
      makeItem('apples'), makeItem('bananas', { checked: true }),
      makeItem('carrots', { coveragePending: true }),
    ] })
    renderShoppingList()
    const checkbox = getItemCheckbox('apples')
    fireEvent.click(screen.getByRole('button', { name: 'Check remaining items in Fresh Produce (1)' }))
    expect(bulkMutationEvents).toEqual(['mutate'])
    expect(checkbox).toHaveAttribute('aria-pressed', 'true')
    expect(getItemCheckbox('carrots')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByText('Checked 1 item')).not.toBeInTheDocument()

    await act(async () => { resolveNextBulkMutation() })
    expect(bulkMutationEvents).toEqual(['mutate', 'resolve'])
    expect(getItemCheckbox('apples')).toBe(checkbox)
    expect(checkbox).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Checked 1 item')).toBeInTheDocument()
  })

  it('rolls back a failed batch without reverting a newer individual check', async () => {
    currentShoppingList = makeList({ items: [
      makeItem('apples'), makeItem('bananas'), makeItem('milk', { categoryKey: 'dairy' }),
    ] })
    renderShoppingList()
    fireEvent.click(screen.getByRole('button', { name: 'Check remaining items in Fresh Produce (2)' }))
    fireEvent.click(getItemCheckbox('milk'))
    expect(getItemCheckbox('apples')).toHaveAttribute('aria-pressed', 'true')
    expect(getItemCheckbox('bananas')).toHaveAttribute('aria-pressed', 'true')
    await act(async () => { bulkMutationRejectors.shift()?.() })
    expect(getItemCheckbox('apples')).toHaveAttribute('aria-pressed', 'false')
    expect(getItemCheckbox('bananas')).toHaveAttribute('aria-pressed', 'false')
    expect(getItemCheckbox('milk')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('Checked 2 items')).not.toBeInTheDocument()
    await resolveNextCheckMutation()
  })

  it('unchecks only visible settled purchases and undoes just those changes', async () => {
    currentShoppingList = makeList({ items: [
      makeItem('apples', { checked: true }), makeItem('pears'), makeItem('bananas'),
      makeItem('milk', { checked: true, categoryKey: 'dairy' }),
    ] })
    renderShoppingList()
    fireEvent.click(getItemCheckbox('pears'))
    const uncheck = screen.getByRole('button', { name: 'Uncheck all visible purchases in Fresh Produce (1)' })
    fireEvent.click(uncheck)
    expect(getItemCheckbox('apples')).toHaveAttribute('aria-pressed', 'false')
    expect(getItemCheckbox('pears')).toHaveAttribute('aria-pressed', 'true')
    expect(uncheck).toBeDisabled()
    await resolveNextCheckMutation()
    await act(async () => { resolveNextBulkMutation() })
    expect(currentShoppingList.items.map(item => item.checked)).toEqual([false, true, false, true])
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    expect(currentShoppingList.items.map(item => item.checked)).toEqual([true, true, false, true])
  })

  it('bulk Undo restores only newly checked rows using the captured revision and coverage', async () => {
    currentShoppingList = makeList({ items: [
      makeItem('apples', { inspectedCoverage: { 'manual:apples': { version: 2, basis: null } } }),
      makeItem('pears'),
      makeItem('bananas', { checked: true }),
    ] })
    renderShoppingList()
    fireEvent.click(screen.getByRole('button', { name: 'Check remaining items in Fresh Produce (2)' }))
    await act(async () => { resolveNextBulkMutation() })
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    expect(restoreChecksMutation).toHaveBeenCalledTimes(1)
    expect(restoreChecksMutation.mock.calls[0][0]).toEqual({
      observedRevision: 2, inspectedCoverage: { 'manual:apples': { version: 2, basis: null } },
      mutation: { type: 'setCheckedMany', rowRefs: ['manual:apples', 'manual:pears'], checked: false },
    })
    expect(currentShoppingList.items.map(item => item.checked)).toEqual([false, false, true])
  })

  it('rejected bulk Undo shows existing mutation feedback without escaping or retrying', async () => {
    const message = 'Shopping changed in another session. Review the latest list and try again.'
    restoreChecksMutation.mockRejectedValue(new Error(message))
    currentShoppingList = makeList({ items: [makeItem('apples'), makeItem('bananas')] })
    renderShoppingList()
    fireEvent.click(screen.getByRole('button', { name: 'Check remaining items in Fresh Produce (2)' }))
    await act(async () => { resolveNextBulkMutation() })
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    const retained = structuredClone(currentShoppingList)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('alert')).not.toHaveTextContent('Checked')
    expect(restoreChecksMutation).toHaveBeenCalledTimes(1)
    expect(currentShoppingList).toEqual(retained)
  })

  it("hides an item immediately, then restores it in the same category when undo is clicked", async () => {
    currentShoppingList = makeList({
      items: [makeItem("garlic")],
    })

    renderShoppingList()

    chooseRowAction("Remove from list")

    expect(screen.queryByText("garlic")).not.toBeInTheDocument()
    expect(screen.queryByText("Fresh Produce")).not.toBeInTheDocument()
    expect(screen.getByRole("alert")).toHaveTextContent('"garlic" removed from list')

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    })

    expect(within(screen.getByTestId("shopping-category-produce")).getByRole("heading", { name: "Fresh Produce" })).toBeInTheDocument()
    expect(screen.getByText("garlic")).toBeInTheDocument()
    expect(removeItemMutate).toHaveBeenCalledWith(
      expect.objectContaining({ rowId: "manual:garlic" }),
      expect.any(Object)
    )
  })

  it("keeps an immediate delete committed after the undo window expires", async () => {
    currentShoppingList = makeList({
      items: [makeItem("garlic")],
    })

    renderShoppingList()

    chooseRowAction("Remove from list")

    expect(screen.queryByText("garlic")).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(5200)
    })

    expect(removeItemMutate).toHaveBeenCalledTimes(1)
    expect(removeItemMutate).toHaveBeenCalledWith(
      expect.objectContaining({ rowId: "manual:garlic" }),
      expect.any(Object)
    )
    expect(screen.queryByText("garlic")).not.toBeInTheDocument()
    expect(screen.queryByText("Fresh Produce")).not.toBeInTheDocument()
  })

  it("commits the visible destructive action immediately when dismiss is clicked", async () => {
    currentShoppingList = makeList({
      items: [makeItem("garlic")],
    })

    renderShoppingList()

    chooseRowAction("Remove from list")

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    })

    expect(removeItemMutate).toHaveBeenCalledTimes(1)
    expect(removeItemMutate).toHaveBeenCalledWith(
      expect.objectContaining({ rowId: "manual:garlic" }),
      expect.any(Object)
    )
    expect(screen.queryByText("garlic")).not.toBeInTheDocument()
  })

  it("queues later destructive actions without force-committing the earlier one", async () => {
    currentShoppingList = makeList({
      items: [makeItem("garlic"), makeItem("onion")],
    })

    renderShoppingList()

    chooseRowAction("Remove from list")

    expect(screen.getByRole("alert")).toHaveTextContent('"garlic" removed from list')
    expect(screen.queryByText("garlic")).not.toBeInTheDocument()

    chooseRowAction("Remove from list")

    expect(removeItemMutate).toHaveBeenCalledTimes(2)
    expect(screen.getByRole("alert")).toHaveTextContent('"garlic" removed from list')
    expect(screen.queryByText("onion")).not.toBeInTheDocument()

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    })

    expect(screen.getByText("garlic")).toBeInTheDocument()
    expect(screen.queryByText("onion")).not.toBeInTheDocument()
    expect(removeItemMutate).toHaveBeenCalledTimes(2)

    act(() => {
      vi.advanceTimersByTime(5200)
    })

    expect(removeItemMutate).toHaveBeenCalledTimes(2)
    expect(screen.queryByText("onion")).not.toBeInTheDocument()
  })

  it("removes recipe items authoritatively and restores them on undo", async () => {
    currentShoppingList = makeList({
      items: [
        makeItem("garlic", { sources: [{
          recipeId: "11111111-1111-4111-8111-111111111111",
          recipeName: "Stew",
        }] }),
        makeItem("rice", { sources: [{ recipeName: "Manual" }] }),
      ],
    })

    currentSelections = [{ recipeId: '11111111-1111-4111-8111-111111111111', recipeName: 'Stew', label: 'Stew', selectedServings: 4 }]
    renderShoppingList()

    openRecipes()
    fireEvent.click(screen.getAllByRole("button", { name: 'Remove all items from Stew' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    expect(screen.queryByText("garlic")).not.toBeInTheDocument()
    expect(screen.getByText("rice")).toBeInTheDocument()
    expect(screen.getByRole("alert")).toHaveTextContent('Items from "Stew" removed')

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    })

    expect(removeRecipeItemsMutate).toHaveBeenCalledTimes(1)
    expect(screen.getByText("garlic")).toBeInTheDocument()
    openRecipes()
    expect(screen.getAllByText("Stew").length).toBeGreaterThan(0)
  })

  it("clears immediately and passes the committed manual-only result unchanged to Undo", async () => {
    currentShoppingList = makeList({
      items: [makeItem("garlic")],
      already_have: [makeItem("rice")],
      excluded: [makeItem("cilantro", { excludedBy: "cilantro" })],
    })

    renderShoppingList()
    toggleCategory("produce")
    expectCategoryExpanded("produce", false)

    requestClear()

    expect(screen.queryByText("garlic")).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "In Pantry" })).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Excluded" })).not.toBeInTheDocument()

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    })

    expect(clearListMutate).toHaveBeenCalledTimes(1)
    expect(restoreContentMutate).toHaveBeenCalledWith({
      ownerUserId: 'user-1', postClearRevision: 8, undoAvailable: true, content: { recipeEntries: {} },
    })
    expect(screen.getByText("garlic")).toBeInTheDocument()
    expectCategoryExpanded("produce", true)
    expect(screen.getAllByText("In Pantry").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Excluded").length).toBeGreaterThan(0)
  })

  it('offers recipe-bearing Undo only after the committed capability confirms it', () => {
    currentShoppingList = makeList({ items: [makeItem('garlic')], source_recipes: ['recipe-soup'] })
    const preferences = structuredClone(currentConfig)
    renderShoppingList()
    requestClear()
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Undo is available for 10 minutes')
    expect(clearListMutate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Clear list' }))
    expect(screen.getByText('Shopping list cleared')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    expect(currentShoppingList.items).toEqual([])
    expect(currentShoppingList.source_recipes).toEqual([])
    expect(currentConfig).toEqual(preferences)
    expect(restoreContentMutate).not.toHaveBeenCalled()
  })

  it('reports an already-empty Clear without an Undo action', () => {
    currentShoppingList = makeList({ items: [makeItem('garlic')] })
    clearListMutate.mockImplementation((_value, options) => {
      setShoppingList(makeList())
      options.onSuccess(null)
    })
    renderShoppingList()
    requestClear()
    expect(screen.getByText('Shopping list is already clear')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    expect(currentShoppingList.items).toEqual([])
    expect(restoreContentMutate).not.toHaveBeenCalled()
  })

  it('withholds Undo when the committed Clear reports no capability', () => {
    currentShoppingList = makeList({ items: [makeItem('garlic')] })
    clearListMutate.mockImplementation((_value, options) => {
      setShoppingList(makeList())
      options.onSuccess({ ownerUserId: 'user-1', postClearRevision: 9, undoAvailable: false,
        content: { recipeEntries: { hidden: {} } } })
    })
    renderShoppingList()
    requestClear()
    expect(screen.getByText('Shopping list cleared. Undo is unavailable for this Clear.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    expect(restoreContentMutate).not.toHaveBeenCalled()
  })

  it('can cancel a Clear containing only hidden recipe selections', () => {
    currentShoppingList = makeList({ source_recipes: ['hidden-recipe'] })
    renderShoppingList()
    requestClear()
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Undo is available for 10 minutes')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(clearListMutate).not.toHaveBeenCalled()
    expect(currentShoppingList.source_recipes).toEqual(['hidden-recipe'])
  })

  it("moves an excluded item back into its category immediately without duplicate rendering", async () => {
    currentShoppingList = makeList({
      items: [makeItem("apples")],
      excluded: [
        makeItem("cilantro", {
          amount: 2,
          unit: "bunches",
          excludedBy: "cilantro",
          sources: [{ recipeName: "Taco Night" }],
        }),
      ],
    })

    renderShoppingList()
    toggleCategory("produce")
    expectCategoryExpanded("produce", false)

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Restore cilantro 2 bunches Excluded: cilantro" }))
    })

    expect(moveExcludedMutate).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("heading", { name: "Excluded" })).not.toBeInTheDocument()
    expect(within(screen.getByTestId("shopping-category-produce")).getByRole("heading", { name: "Fresh Produce" })).toBeInTheDocument()
    expectCategoryExpanded("produce", true)
    expect(screen.getAllByText("cilantro")).toHaveLength(1)
    expect(screen.getByRole("alert")).toHaveTextContent('Restored "cilantro" to shopping list')

    resolveNextExcludedMove()

    expect(within(screen.getByTestId("shopping-category-produce")).getByRole("heading", { name: "Fresh Produce" })).toBeInTheDocument()
    expect(screen.getAllByText("cilantro")).toHaveLength(1)
  })

  it("restores only the clicked duplicate from pantry and excluded sections", () => {
    currentShoppingList = makeList({
      items: [makeItem("apples", { rowId: "row-apples" })],
      already_have: [
        makeItem("milk", { rowId: "row-milk-cup", amount: 1, unit: "cup", sources: [{ recipeName: "Cereal" }] }),
        makeItem("milk", { rowId: "row-milk-bottle", amount: 1, unit: "bottle", sources: [{ recipeName: "Coffee" }] }),
      ],
      excluded: [
        makeItem("salt", { rowId: "row-salt-tsp", amount: 1, unit: "tsp", excludedBy: "salt", sources: [{ recipeName: "Soup" }] }),
        makeItem("salt", { rowId: "row-salt-tbsp", amount: 1, unit: "tbsp", excludedBy: "salt", sources: [{ recipeName: "Stew" }] }),
      ],
    })

    renderShoppingList()
    toggleCategory("produce")
    expectCategoryExpanded("produce", false)

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Restore milk In pantry" }))
    })
    act(() => {
      fireEvent.click(screen.getAllByRole("button", { name: "Restore salt Excluded: salt" })[0])
    })

    expect(moveToListMutate).toHaveBeenCalledWith(
      expect.objectContaining({ rowId: "manual:row-milk-cup" }),
      expect.any(Object)
    )
    expect(moveExcludedMutate).toHaveBeenCalledWith(
      expect.objectContaining({ rowId: "manual:row-salt-tsp" }),
      expect.any(Object)
    )
    expectCategoryExpanded("produce", true)
    expect(currentShoppingList.items.map((item) => item.rowId)).toEqual([
      "manual:row-apples",
      "manual:row-milk-cup",
      "manual:row-salt-tsp",
    ])
    expect(currentShoppingList.already_have.map((item) => item.rowId)).toEqual(["manual:row-milk-bottle"])
    expect(currentShoppingList.excluded.map((item) => item.rowId)).toEqual(["manual:row-salt-tbsp"])
  })

  it("keeps pantry and excluded sections reachable when active items are empty", async () => {
    currentShoppingList = makeList({
      items: [],
      already_have: [makeItem("rice", { amount: 2, unit: "cups", sources: [{ recipeName: "Bowl" }] })],
      excluded: [makeItem("cilantro", { amount: 1, unit: "bunch", excludedBy: "cilantro", sources: [{ recipeName: "Tacos" }] })],
    })

    renderShoppingList()

    expect(screen.queryByText("No shopping list yet")).not.toBeInTheDocument()
    expect(screen.getAllByText("In Pantry").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Excluded").length).toBeGreaterThan(0)
    expect(screen.queryByText("2 cups")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Restore rice In pantry" })).toBeInTheDocument()
    expect(screen.getByText("Excluded: cilantro")).toBeInTheDocument()
  })

  it("gives the empty shopping state clear next steps", () => {
    currentShoppingList = makeList()

    renderShoppingList()

    expect(screen.getByText("Your shopping list is clear")).toBeInTheDocument()
    expect(screen.getByText("Add item")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Browse Recipes" })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Browse Recipes" }))

    expect(routerPush).toHaveBeenCalledWith("/recipes")
  })

  it("keeps successful manual additions when another item is a duplicate", async () => {
    currentShoppingList = makeList({
      items: [makeItem("milk")],
    })

    addShoppingItemMutateAsync.mockImplementation(async ({ itemName }: { itemName: string }) => {
      if (itemName.toLowerCase() === "milk") {
        throw new Error("Item already in shopping list")
      }

      updateShoppingList((prev) => ({
        ...prev,
        items: [...prev.items, makeItem(itemName.toLowerCase(), { rowId: `row-${itemName.toLowerCase()}` })],
      }))
      return { rowId: `row-${itemName.toLowerCase()}` }
    })

    renderShoppingList()

    fireEvent.change(screen.getByPlaceholderText(/add milk, apples, basil/i), {
      target: { value: "milk, eggs" },
    })
    await act(async () => {
      fireEvent.submit(screen.getByPlaceholderText(/add milk, apples, basil/i).closest("form")!)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByText("eggs")).toBeInTheDocument()
    expect(screen.queryByText(
      'Added "eggs" to shopping list; "milk" was already on the shopping list'
    )).not.toBeInTheDocument()
  })

  it("edits a manual item inline without removing and re-adding it", async () => {
    currentShoppingList = makeList({
      items: [makeItem("garlic", { rowId: "row-garlic", amount: 1, unit: "" })],
    })

    renderShoppingList()

    chooseRowAction("Edit item")
    expect(screen.getByText("Edit manual item")).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText("Manual item name"), {
      target: { value: "shallots" },
    })
    fireEvent.change(screen.getByLabelText("Manual item amount"), {
      target: { value: "1/2" },
    })
    fireEvent.change(screen.getByLabelText("Manual item unit"), {
      target: { value: "lb" },
    })

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
      await Promise.resolve()
    })

    expect(updateShoppingItemMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        item: expect.objectContaining({ rowId: "manual:row-garlic" }),
        updates: {
          itemName: "shallots",
          amount: 0.5,
          unit: "lb",
        },
      })
    )
    expect(screen.queryByText("Edit manual item")).not.toBeInTheDocument()
    const updatedRow = screen.getByText("shallots").closest("li")
    expect(updatedRow).not.toBeNull()
    expect(updatedRow).not.toHaveTextContent(/(1\/2|½)\s*lb/i)
  })

  it("keeps manual edits inline when the rename would create a duplicate", async () => {
    currentShoppingList = makeList({
      items: [
        makeItem("garlic", { rowId: "row-garlic", amount: 1 }),
        makeItem("milk", { rowId: "row-milk", amount: 1 }),
      ],
    })

    updateShoppingItemMutateAsync.mockRejectedValueOnce(new Error("Item already in shopping list"))

    renderShoppingList()

    chooseRowAction("Edit item")
    fireEvent.change(screen.getByLabelText("Manual item name"), {
      target: { value: "milk" },
    })

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
      await Promise.resolve()
    })

    const editor = screen.getByText("Edit manual item").closest("form")
    expect(editor).not.toBeNull()
    expect(within(editor as HTMLFormElement).getByRole("alert")).toHaveTextContent(
      '"milk" is already on the shopping list. Choose a different ingredient name or cancel this edit.'
    )
    expect(screen.getByText("Edit manual item")).toBeInTheDocument()
    expect(screen.getByText("garlic")).toBeInTheDocument()
  })
  it('targets duplicate Soup selections and a recipe named Manual by UUID even without rows', () => {
    currentSelections = [
      { recipeId: 'soup-a', recipeName: 'Soup', label: 'Soup (1)', selectedServings: 4 },
      { recipeId: 'soup-b', recipeName: 'Soup', label: 'Soup (2)', selectedServings: 4 },
      { recipeId: 'manual-recipe', recipeName: 'Manual', label: 'Manual', selectedServings: 4 },
    ]
    currentShoppingList = makeList({ source_recipes: currentSelections.map(entry => entry.recipeId) })
    renderShoppingList()
    openRecipes()
    const panel = within(screen.getByTestId('shopping-recipe-context'))
    expect(screen.getByText(/Nothing left to buy/)).toBeVisible()
    fireEvent.click(panel.getByRole('button', { name: 'View Soup (2)' }))
    expect(routerPush).toHaveBeenLastCalledWith('/recipes/soup-b?from=shopping')
    fireEvent.click(panel.getByRole('button', { name: 'View Manual' }))
    expect(routerPush).toHaveBeenLastCalledWith('/recipes/manual-recipe?from=shopping')
    fireEvent.click(panel.getByRole('button', { name: 'Remove all items from Soup (2)' }))
    expect(removeRecipeItemsMutate).toHaveBeenCalledWith({ recipeId: 'soup-b', recipeName: 'Soup (2)' }, expect.anything())
  })

  it.each(['shopping', 'pantry'])('shows %s read recovery instead of empty success', (dependency) => {
    const retry = vi.fn()
    currentReadState = dependency === 'shopping'
      ? { data: undefined, hasDocument: false, documentError: new Error('offline'), retryDocument: retry }
      : { data: undefined, hasDocument: true, hasPantry: false, pantryError: new Error('offline'), retryPantry: retry }
    renderShoppingList()
    expect(screen.queryByText('Your shopping list is clear')).not.toBeInTheDocument()
    expect(screen.getByText(dependency === 'shopping' ? 'Couldn’t load your shopping list. Try again.' : 'Couldn’t load pantry items. Try again.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledTimes(1)
    for (const add of screen.queryAllByRole('button', { name: 'Add item' })) expect(add).toBeDisabled()
  })

  it('labels cached Pantry availability and keeps unrelated selection removal available', () => {
    currentSelections = [{ recipeId: 'hidden', recipeName: 'Hidden', label: 'Hidden', selectedServings: 4 }]
    currentReadState = { hasDocument: true, hasPantry: true, pantryError: new Error('offline'), retryPantry: vi.fn() }
    renderShoppingList()
    expect(screen.getByText(/Showing the last loaded availability/)).toBeVisible()
    openRecipes()
    expect(screen.getByRole('button', { name: 'Remove all items from Hidden' })).toBeEnabled()
  })

  it('keeps recipe-bearing Clear confirmation when Pantry cannot be loaded', () => {
    currentSelections = [{ recipeId: 'hidden', recipeName: 'Hidden', label: 'Hidden', selectedServings: 4 }]
    currentReadState = { data: undefined, hasDocument: true, hasPantry: false, pantryError: new Error('offline'), retryPantry: vi.fn() }
    renderShoppingList()
    requestClear()
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Undo is available for 10 minutes')
    expect(clearListMutate).not.toHaveBeenCalled()
  })

})
