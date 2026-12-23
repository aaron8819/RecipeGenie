import { afterEach, expect, it, vi } from "vitest"
import { readShoppingSnapshot, saveShoppingSnapshot } from "../shopping-snapshot"
import { shoppingPendingAttempt, executeShoppingCommand } from "../shopping-command-client"
import { setActivePrincipalId } from "../principal-session"
import { createEmptyShoppingDocument } from "../shopping-document"
import { shoppingDocumentToList } from "../shopping-view"

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  setActivePrincipalId(null)
  vi.unstubAllGlobals()
})

it("retains only display data and retires obsolete trips without crossing accounts", () => {
  const document = createEmptyShoppingDocument()
  document.manualItems.push({ id: "salt-id", displayName: "Salt", quantity: null,
    bucket: "items", categoryKey: "pantry", checked: true })
  const list = shoppingDocumentToList("A", { document, contentRevision: 2 })
  saveShoppingSnapshot("A", "trip", 2, list)
  expect(readShoppingSnapshot("A")?.rows).toEqual([{ label: expect.stringMatching(/salt/i), checked: true }])
  expect(readShoppingSnapshot("B")).toBeNull()
  saveShoppingSnapshot("A", "old", 1, list)
  expect(readShoppingSnapshot("A")?.trip).toBe("trip")
  saveShoppingSnapshot("A", "new", 3, undefined)
  expect(readShoppingSnapshot("A")).toBeNull()
})

it.each([undefined, "42"])("surfaces an interrupted operation and preserves admission %s", async sequence => {
  setActivePrincipalId("A")
  const command = { protocol: 1, observedRevision: 5, tripId: "trip",
    mutation: { type: "setChecked", rowRef: "manual:salt", checked: true } } as const
  const attempt = { operationId: crypto.randomUUID(), command, sequence }
  sessionStorage.setItem("shopping-attempt-v1:A", JSON.stringify(attempt))
  expect(shoppingPendingAttempt("B")).toBeNull()
  expect(JSON.parse(shoppingPendingAttempt("A")!)).toMatchObject({ failure: "OutcomeUnknown" })
  const requests: { operationId: string; phase: string }[] = []
  vi.stubGlobal("fetch", async (_url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body))
    requests.push(body)
    return Response.json(body.phase === "recover" ? { status: "Admitted", sequence: "42" } :
      { status: "AlreadyApplied", receipt: { revision: 6, outcome: "Applied" } })
  })
  await executeShoppingCommand("A", command)
  expect(requests.map(r => r.phase)).toEqual(sequence ? ["execute"] : ["recover", "execute"])
  expect(requests.every(r => r.operationId === attempt.operationId)).toBe(true)
  expect(shoppingPendingAttempt("A")).toBeNull()
})
