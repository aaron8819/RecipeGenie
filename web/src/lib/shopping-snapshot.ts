import type { ShoppingList } from "@/types/database"
import { formatShoppingPurchaseAmount, shoppingPurchaseDisplayName } from "./shopping-quantity-display"

export type ShoppingSnapshot = {
  owner: string
  trip: string
  revision: number
  saved: number
  rows: { label: string; checked: boolean }[]
}

const key = (owner: string) => "rg-shopping-view-v1:" + owner

// Display only. A local copy must never seed Query, coverage or command state.
export function readShoppingSnapshot(owner: string): ShoppingSnapshot | null {
  try {
    const value: ShoppingSnapshot = JSON.parse(localStorage.getItem(key(owner)) ?? "null")
    if (value?.owner !== owner || !value.trip || !Number.isFinite(value.saved) ||
      !Number.isSafeInteger(value.revision) || !Array.isArray(value.rows) ||
      !value.rows.every(row => typeof row.label === "string" && typeof row.checked === "boolean")) return null
    return value
  } catch { return null }
}

export function saveShoppingSnapshot(owner: string, trip: string | undefined, revision: number, list: ShoppingList | undefined) {
  try {
    const previous = readShoppingSnapshot(owner)
    if (trip && previous && previous.revision > revision) return
    if (!trip || !list || list.user_id !== owner) {
      if (!trip || previous?.trip !== trip || previous.revision !== revision) localStorage.removeItem(key(owner))
      return
    }
    const snapshot: ShoppingSnapshot = {
      owner, trip, revision, saved: Date.now(),
      rows: list.items.map(item => ({
        label: [formatShoppingPurchaseAmount(item), shoppingPurchaseDisplayName(item)].filter(Boolean).join(" "),
        checked: !!item.checked,
      })),
    }
    localStorage.setItem(key(owner), JSON.stringify(snapshot))
  } catch { /* Storage availability cannot block live Shopping. */ }
}
