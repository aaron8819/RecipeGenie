"use client"

import { useState } from "react"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { usePortableCookbook } from "@/hooks/use-portable-cookbook"

export function CookbookBackup({ close }: { close: () => void }) {
  const { owner, snapshot, preview, apply } = usePortableCookbook()
  const [review, setReview] = useState<Awaited<ReturnType<typeof preview>> | null>(null)
  const [status, setStatus] = useState("")
  const [busy, setBusy] = useState(false)
  const plan = review?.source.owner === owner ? review?.plan : null

  async function run(action: () => Promise<string>) {
    setBusy(true)
    setStatus("Working…")
    try {
      setStatus(await action())
    } catch (error) {
      setReview(null)
      setStatus(error instanceof SyntaxError ? "Invalid JSON file." :
        error instanceof Error ? error.message : "Could not confirm the change. Preview again.")
    } finally {
      setBusy(false)
    }
  }

  async function download() {
    const book = await snapshot()
    const blob = new Blob([JSON.stringify(book)], { type: "application/json" })
    if (blob.size > 64 * 1024 * 1024) throw new Error("Backup exceeds the 64 MB supported round-trip limit.")
    const link = document.createElement("a")
    link.href = URL.createObjectURL(blob)
    link.download = "recipe-genie-backup-v1-" + new Date().toISOString().slice(0, 10) + ".json"
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    return "Download requested for " + book.recipes.length + " recipes and related records."
  }

  function restore(part: Parameters<typeof apply>[2]) {
    if (!review || !plan) return
    void run(async () => {
      await apply(review.source, plan, part)
      setReview(null)
      return "Saved. Preview the file again to check remaining records."
    })
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) close() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogTitle>Cookbook backup</DialogTitle>
      <DialogDescription>
        All recipes, saved import sources, notes, favorites, image links, cooking history, plans, templates, pantry,
        settings, saved audit preferences on this device and confirmed Shopping data.
        Image files, shares, pending changes and active sessions are excluded.
        Store this private file securely.
      </DialogDescription>
      <Button disabled={busy} onClick={() => void run(download)}>Download complete backup</Button>
      <label className="grid gap-2">Preview a backup from this account
        <input type="file" accept="application/json,.json" disabled={busy}
          onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ""
            setReview(null)
            if (file) void run(async () => {
              setReview(await preview(file))
              return "Preview only. Existing records will be kept."
            })
          }} />
      </label>
      <p role="status">{status}</p>
      {plan && <>
        <p>{plan.count} missing records · {plan.unchanged} unchanged · {plan.conflicts.length} skipped</p>
        <p>{plan.rows.recipes.length} recipes, {plan.rows.history.length} journal entries,
          {" "}{plan.rows.weeks.length} weeks, {plan.rows.templates.length} templates,
          {" "}{plan.rows.pantry.length} pantry items{plan.rows.settings && ", planner settings"}.</p>
        {plan.rows.recipes.length > 0 && <details><summary>Recipes to add</summary>
          {plan.rows.recipes.map(r => <p key={r.recipe_uuid}>{r.name} · {r.recipe_uuid}</p>)}
        </details>}
        {plan.conflicts.length > 0 && <details open><summary>Conflicts or unavailable sources</summary>
          {plan.conflicts.map((item, i) => <p key={i}>{item}</p>)}
        </details>}
        {plan.count > 0 && <Button disabled={busy} onClick={() => restore("rows")}>Restore missing records</Button>}
        {plan.shopping !== null && <Button disabled={busy || plan.rows.recipes.length > 0}
          onClick={() => restore("shopping")}>Restore trip into empty Shopping</Button>}
        {plan.preferences !== null && <Button disabled={busy} onClick={() => restore("preferences")}>Restore device preferences</Button>}
      </>}
    </DialogContent>
  </Dialog>
}
