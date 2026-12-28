import React from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { canonicalizeRecipeFixture } from "@/test/recipe-fixtures"
import { setActivePrincipalId } from "@/lib/principal-session"
import { useSaveCookingFeedback } from "../use-cooking-feedback"

const request = vi.hoisted(() => ({
  update: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(), maybeSingle: vi.fn(),
}))
vi.mock("@/lib/supabase/client", () => ({ getSupabase: () => ({
  from: (table: string) => {
    if (table !== "recipe_history") throw new Error("Wrong feedback target")
    return request
  },
}) }))

afterEach(() => setActivePrincipalId(null))
it("binds edits to the exact cook and prior note and rejects stale or switched accounts", async () => {
  setActivePrincipalId("owner")
  const client = new QueryClient()
  const recipe = canonicalizeRecipeFixture({ id: "soup", user_id: "owner" })
  const { result } = renderHook(() => useSaveCookingFeedback(recipe), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  })
  request.maybeSingle.mockResolvedValueOnce({ data: { id: 7 } }).mockResolvedValueOnce({ data: null })
  const edit = { id: 7, previous: null, text: "More thyme." }
  await act(async () => { await result.current.mutateAsync(edit) })
  expect(request.eq.mock.calls).toEqual([["id", 7], ["user_id", "owner"], ["recipe_uuid", "soup"]])
  expect(request.is).toHaveBeenCalledWith("feedback", null)
  await act(async () => {
    await expect(result.current.mutateAsync({ ...edit, previous: "Older" })).rejects.toThrow(/confirm/)
    setActivePrincipalId("someone else")
    await expect(result.current.mutateAsync(edit)).rejects.toThrow(/Account/)
  })
  expect(request.update).toHaveBeenCalledTimes(2)
})
