import { useCookingEvents } from "@/hooks/use-cooking-feedback"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { auditRequest, cookingPreferences } from "@/lib/recipe-audit"
import type { Recipe } from "@/types/database"

export function RecipeAuditDialog({ recipe, close, restoreFocus }: {
  recipe: Recipe
  close: () => void
  restoreFocus: (event: Event) => void
}) {
  const key = "recipe-audit-preferences:" + recipe.user_id
  const [preferences, setPreferences] = useState(() => {
    try { return localStorage.getItem(key) ?? cookingPreferences }
    catch { return cookingPreferences }
  })
  const [objective, setObjective] = useState("Optimize flavor and convenience")
  const [constraints, setConstraints] = useState("")
  const events = useCookingEvents(recipe)
  const observations = events.data?.filter(event => event.feedback).slice(0, 5).map(event => event.feedback) ?? []
  const [includeFeedback, setIncludeFeedback] = useState(false)
  const [includeNotes, setIncludeNotes] = useState(false)
  const [status, setStatus] = useState("")
  const request = auditRequest(recipe, objective, preferences, constraints) +
    (includeFeedback && observations.length ? "\n\nRecent observations, not global rules: " + JSON.stringify(observations) : "") +
    (includeNotes ? "\n\nSaved recipe notes: " + JSON.stringify(recipe.notes) : "")
  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent className="max-h-[88dvh] overflow-y-auto" onCloseAutoFocus={restoreFocus}>
      <DialogTitle>Request a recipe audit</DialogTitle>
      <DialogDescription>
        Review what you share. Paste the request into ChatGPT or Codex, then paste its JSON into Edit Recipe → Replace from text.
      </DialogDescription>
      <label>Objective
        <input className="block w-full rounded-md border p-2" value={objective}
          onChange={event => setObjective(event.target.value)} />
      </label>
      <label>Cooking preferences
        <Textarea rows={5} value={preferences} onChange={event => setPreferences(event.target.value)} />
      </label>
      <Button variant="outline" onClick={() => {
        try {
          if (preferences.trim()) localStorage.setItem(key, preferences)
          else localStorage.removeItem(key)
          setStatus(preferences.trim() ? "Preferences saved on this device." : "Saved preferences removed.")
        } catch { setStatus("Device storage unavailable. You can still copy the request.") }
      }}>Save preferences on this device</Button>
      <label>For this recipe only
        <Textarea placeholder="Decisions to keep, ingredients available, equipment or feedback"
          value={constraints} onChange={event => setConstraints(event.target.value)} />
      </label>
      {observations.length > 0 && <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={includeFeedback} onChange={event => setIncludeFeedback(event.target.checked)} />
        Include recent cooking feedback ({observations.length})
      </label>}
      {!!recipe.notes?.length && <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={includeNotes} onChange={event => setIncludeNotes(event.target.checked)} />
        Include my saved recipe notes
      </label>}
      <details><summary>Review request</summary>
        <Textarea aria-label="Audit request" readOnly rows={8} value={request} onFocus={event => event.target.select()} />
      </details>
      <Button disabled={!objective.trim()} onClick={async () => {
        try { await navigator.clipboard.writeText(request); setStatus("Request copied.") }
        catch { setStatus("Open Review request to select and copy the text.") }
      }}>Copy audit request</Button>
      <p role="status">{status}</p>
    </DialogContent>
  </Dialog>
}
