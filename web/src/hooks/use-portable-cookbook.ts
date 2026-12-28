"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useAuthContext } from "@/lib/auth-context"
import { getSupabase } from "@/lib/supabase/client"
import { getActivePrincipalId } from "@/lib/principal-session"
import { PRINCIPAL_QUERY_ROOT } from "@/lib/query-keys"
import { previewCookbook, readCookbook, type Cookbook } from "@/lib/portable-cookbook"
import { canonicalShoppingPayload, readShoppingCommand, SHOPPING_COMMAND_BYTES } from "@/lib/shopping-command"
import { executeShoppingCommand, shoppingPendingAttempt } from "@/lib/shopping-command-client"

export function usePortableCookbook() {
  const owner = useAuthContext().user?.id
  const cache = useQueryClient()
  const key = "recipe-audit-preferences:" + owner

  function checkOwner() {
    if (!owner || getActivePrincipalId() !== owner) throw new Error("Account changed. Reopen the backup dialog.")
    return owner
  }

  async function snapshot() {
    checkOwner()
    const { data, error } = await getSupabase().rpc("portable_cookbook")
    if (error || !data || typeof data !== "object") throw new Error("Could not read the complete cookbook. Check the connection and database version.")
    return readCookbook({ ...data, preferences: localStorage.getItem(key) }, checkOwner())
  }

  async function compare(source: Cookbook) {
    const live = await snapshot()
    if (!source.history.length) return previewCookbook(source, live)
    const { data, error } = await getSupabase().rpc("undone_cook_ids")
    checkOwner()
    if (error || !data) throw new Error("Could not verify undone meals. Preview again.")
    return previewCookbook(source, live, new Set(data))
  }

  async function preview(file: File) {
    if (file.size > 64 * 1024 * 1024) throw new Error("This file exceeds the 64 MB import limit.")
    const source = readCookbook(JSON.parse(await file.text()), checkOwner())
    return { source, plan: await compare(source) }
  }

  async function apply(source: Cookbook, plan: ReturnType<typeof previewCookbook>, part: "rows" | "shopping" | "preferences") {
    const fresh = await compare(source)
    if (canonicalShoppingPayload(fresh) !== canonicalShoppingPayload(plan)) throw new Error("The cookbook changed. Preview the file again.")
    const user = checkOwner()
    if (part === "preferences" && plan.preferences !== null) {
      if (localStorage.getItem(key) !== null) throw new Error("Preferences changed. Preview again.")
      localStorage.setItem(key, plan.preferences)
      return
    }
    try {
      if (part === "rows" && plan.count) {
        const { error } = await getSupabase().rpc("import_cookbook_rows", { p_rows: plan.rows })
        if (error) throw new Error("Import could not be confirmed. Preview again before retrying.")
      } else if (part === "shopping" && plan.shopping !== null) {
        const command = readShoppingCommand({
          protocol: 1, observedRevision: 0, mutation: { type: "importTrip", document: plan.shopping },
        })
        if (!command || new Blob([JSON.stringify(command)]).size > SHOPPING_COMMAND_BYTES - 256) {
          throw new Error("This trip exceeds the supported Shopping command limits.")
        }
        if (shoppingPendingAttempt(user)) throw new Error("Resolve the pending change in Shopping first.")
        await executeShoppingCommand(user, command)
      }
    } finally {
      await cache.invalidateQueries({ queryKey: [PRINCIPAL_QUERY_ROOT, user] })
    }
  }
  return { owner, snapshot, preview, apply }
}
