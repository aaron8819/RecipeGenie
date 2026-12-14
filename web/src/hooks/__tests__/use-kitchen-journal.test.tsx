import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { expect, it, vi } from "vitest"
import { useKitchenJournal } from "../use-kitchen-journal"

const auth = vi.hoisted(() => ({ user: { id: "owner-a" }, loading: false }))
const page = vi.hoisted(() => vi.fn())
vi.mock("@/lib/auth-context", () => ({ useAuthContext: () => auth }))
vi.mock("@/lib/supabase/client", () => ({
  getSupabase: () => ({
    from(table: string) {
      expect(table).toBe("recipe_history")
      return {
        select() { return this },
        eq(key: string, owner: string) {
          expect([key, owner]).toEqual(["user_id", auth.user.id])
          return this
        },
        gte() { return this },
        lt() { return this },
        order() { return this },
        range(offset: number) { return { abortSignal: () => page(offset) } },
      }
    },
  }),
}))

it("reads short pages, isolates account changes and rejects a foreign row", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const day = new Date(2026, 11, 13, 12)
  const event = { date_made: day.toISOString(), recipe_uuid: "dish", user_id: auth.user.id }
  page.mockResolvedValueOnce({ data: [{ ...event, id: 1 }], count: 2 })
      .mockResolvedValueOnce({ data: [{ ...event, id: 2 }], count: 2 })
      .mockResolvedValueOnce({ data: [{ ...event, id: 1 }], count: 1 })
  const { result, rerender, unmount } = renderHook(() => useKitchenJournal(day, 0, true), {
    wrapper: ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  })
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  expect(page.mock.calls).toEqual([[0], [1]])
  expect(result.current.data?.[6].items.map(i => i.id)).toEqual([2, 1])
  auth.user.id = "owner-b"
  rerender()
  expect(result.current.data).toBeUndefined()
  await waitFor(() => expect(result.current.isError).toBe(true))
  expect(result.current.error?.message).toBe("Unexpected history owner")
  unmount()
  client.clear()
})
