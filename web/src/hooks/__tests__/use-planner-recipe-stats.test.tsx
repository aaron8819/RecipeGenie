import React from "react"
import { act, renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { describe, expect, it, vi } from "vitest"
import type { RecipeHistory, RecipeHistoryStatsRow } from "@/types/database"
import {
  getRecipeHistoryQueryKey,
  getRecipeHistoryStatsQueryKey,
  useMarkRecipeAsMade,
  useUnmarkRecipeAsMade,
} from "@/hooks/use-planner"

const USER_ID = "user-1"

vi.mock("@/lib/auth-context", () => ({
  useAuthContext: () => ({ user: { id: "user-1" } }),
}))

const insertMock = vi.fn()
const deleteEqMock = vi.fn()
const maybeSingleMock = vi.fn()

vi.mock("@/lib/supabase/client", () => ({
  getSupabase: () => ({
    rpc: insertMock,
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: () => ({
              limit: () => ({
                maybeSingle: maybeSingleMock,
              }),
            }),
          }),
        }),
      }),
      delete: () => ({
        eq: () => ({
          eq: deleteEqMock,
        }),
      }),
    }),
  }),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe("recipe history stats cache freshness", () => {
  it("reuses an uncertain completion after remount but gives a repeat cook a fresh ID", async () => {
    const client = new QueryClient()
    insertMock.mockReset().mockRejectedValueOnce(new Error("lost response"))
      .mockResolvedValueOnce({ data: 42, error: null }).mockResolvedValueOnce({ data: 43, error: null })
    const first = renderHook(() => useMarkRecipeAsMade(), { wrapper: createWrapper(client) })
    await act(async () => { await expect(first.result.current.mutateAsync("recipe-1")).rejects.toThrow() })
    first.unmount()
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true)
    const retry = renderHook(() => useMarkRecipeAsMade(), { wrapper: createWrapper(client) })
    await act(async () => {
      expect(await retry.result.current.mutateAsync("recipe-1")).toEqual({ recipeId: "recipe-1", historyId: 42 })
      expect(await retry.result.current.mutateAsync("recipe-1")).toEqual({ recipeId: "recipe-1", historyId: 43 })
    })
    confirm.mockRestore()
    expect(insertMock.mock.calls[0]).toEqual(insertMock.mock.calls[1])
    expect(insertMock.mock.calls[2][1].p_operation).not.toBe(insertMock.mock.calls[0][1].p_operation)
  })

  it("separates an abandoned attempt and clears terminal Undo without reporting success", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true)
    insertMock.mockReset().mockRejectedValueOnce(new Error("lost response"))
      .mockResolvedValueOnce({ data: 50 }).mockResolvedValueOnce({ error: { code: "RG001" } })
      .mockResolvedValueOnce({ data: 51 })
    const hook = renderHook(() => useMarkRecipeAsMade(), { wrapper: createWrapper(new QueryClient()) })
    const mark = () => hook.result.current.mutateAsync("recipe-2")
    await act(async () => {
      await expect(mark()).rejects.toThrow()
      await expect(mark()).resolves.toMatchObject({ historyId: 50 })
      await expect(mark()).rejects.toThrow(/already undone/)
      await expect(mark()).resolves.toMatchObject({ historyId: 51 })
    })
    expect(new Set(insertMock.mock.calls.map(call => call[1].p_operation)).size).toBe(4)
    expect(confirm).toHaveBeenCalledTimes(2)
    confirm.mockRestore()
  })

  it("optimistically refreshes recipe stats when a recipe is marked as made", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    const pendingInsert = deferred<{ data: number; error: null }>()
    insertMock.mockReturnValueOnce(pendingInsert.promise)

    queryClient.setQueryData<RecipeHistoryStatsRow[]>(getRecipeHistoryStatsQueryKey(USER_ID), [
      { recipe_id: "recipe-1", times_made: 1, last_made: "2026-03-01T00:00:00.000Z" },
    ])

    const { result } = renderHook(() => useMarkRecipeAsMade(), {
      wrapper: createWrapper(queryClient),
    })

    let mutationPromise: Promise<{ recipeId: string }>
    await act(async () => {
      mutationPromise = result.current.mutateAsync("recipe-1")
    })

    await waitFor(() => {
      expect(queryClient.getQueryData<RecipeHistoryStatsRow[]>(getRecipeHistoryStatsQueryKey(USER_ID))).toEqual([
        expect.objectContaining({
          recipe_id: "recipe-1",
          times_made: 2,
        }),
      ])
    })

    pendingInsert.resolve({ data: 42, error: null })
    await act(async () => {
      expect(await mutationPromise!).toEqual({ recipeId: "recipe-1", historyId: 42 })
    })
  })

  it("rolls back a rejected exact-entry Undo and preserves newer history on retry", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    const history: RecipeHistory[] = [
      { id: 43, user_id: USER_ID, recipe_id: "recipe-1", date_made: "2026-03-06T00:00:00.000Z" },
      { id: 42, user_id: USER_ID, recipe_id: "recipe-1", date_made: "2026-03-05T00:00:00.000Z" },
    ]
    const stats = [{ recipe_id: "recipe-1", times_made: 2, last_made: history[0].date_made }]
    queryClient.setQueryData(getRecipeHistoryQueryKey(USER_ID), history)
    queryClient.setQueryData(getRecipeHistoryStatsQueryKey(USER_ID), stats)
    const { result } = renderHook(() => useUnmarkRecipeAsMade(), { wrapper: createWrapper(queryClient) })
    deleteEqMock.mockResolvedValueOnce({ error: new Error("Rejected") })
    const target = { recipeId: "recipe-1", historyId: 42 }
    await act(async () => { await expect(result.current.mutateAsync(target)).rejects.toThrow("Rejected") })
    expect(queryClient.getQueryData(getRecipeHistoryQueryKey(USER_ID))).toEqual(history)
    expect(queryClient.getQueryData(getRecipeHistoryStatsQueryKey(USER_ID))).toEqual(stats)
    deleteEqMock.mockResolvedValueOnce({ error: null })
    await act(async () => { await result.current.mutateAsync(target) })
    expect(deleteEqMock).toHaveBeenLastCalledWith("id", 42)
    expect(queryClient.getQueryData(getRecipeHistoryQueryKey(USER_ID))).toEqual([history[0]])
    expect(queryClient.getQueryData(getRecipeHistoryStatsQueryKey(USER_ID))).toEqual([
      { recipe_id: "recipe-1", times_made: 1, last_made: history[0].date_made },
    ])
  })

  it("recomputes recipe stats when the most recent made entry is unmarked", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })

    const history: RecipeHistory[] = [
      {
        id: 2,
        user_id: "user-1",
        recipe_id: "recipe-1",
        date_made: "2026-03-05T00:00:00.000Z",
      },
      {
        id: 1,
        user_id: "user-1",
        recipe_id: "recipe-1",
        date_made: "2026-03-01T00:00:00.000Z",
      },
    ]

    queryClient.setQueryData(getRecipeHistoryQueryKey(USER_ID), history)
    queryClient.setQueryData<RecipeHistoryStatsRow[]>(getRecipeHistoryStatsQueryKey(USER_ID), [
      { recipe_id: "recipe-1", times_made: 2, last_made: "2026-03-05T00:00:00.000Z" },
    ])

    maybeSingleMock.mockResolvedValueOnce({
      data: { id: 2 },
      error: null,
    })
    deleteEqMock.mockResolvedValueOnce({ error: null })

    const { result } = renderHook(() => useUnmarkRecipeAsMade(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync("recipe-1")
    })

    expect(queryClient.getQueryData<RecipeHistoryStatsRow[]>(getRecipeHistoryStatsQueryKey(USER_ID))).toEqual([
      {
        recipe_id: "recipe-1",
        times_made: 1,
        last_made: "2026-03-01T00:00:00.000Z",
      },
    ])
  })
})
