import { useState } from "react"
import type { Recipe } from "@/types/database"
import { mealRequest, reviewMeal } from "@/lib/meal-suggestions"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"

export function MealRecommendation({ choices, recent, week, dayIndex, pending, add }: {
  choices: Recipe[]
  recent?: ReadonlyMap<string, string>
  week: string
  dayIndex: number
  pending: boolean
  add: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [constraints, setConstraints] = useState("")
  const [answer, setAnswer] = useState("")
  const [status, setStatus] = useState("")
  const candidates = choices.slice(0, 10)
  const request = open ? mealRequest(candidates, recent, week, dayIndex, constraints) : ""
  const proposal = reviewMeal(answer, candidates, week, dayIndex)

  return <details className="shrink-0 text-sm" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer py-2 font-medium">Ask ChatGPT or Codex for a meal</summary>
    {open && <div className="grid gap-2 pb-2">
      <p>Review what you share. Includes ingredients, favorites and recent cooking dates for up to ten unplanned matches. Shopping stays unchanged.</p>
      <Textarea aria-label="Meal preferences and constraints" maxLength={2000}
        placeholder="Preferences, time limit, ingredients on hand and quantities if known"
        value={constraints} onChange={e => { setConstraints(e.target.value); setAnswer(""); setStatus("") }} />
      <Textarea readOnly aria-label="Meal request" value={request} />
      <Button variant="outline" disabled={!candidates.length} onClick={async () => {
        try { await navigator.clipboard.writeText(request); setStatus("Request copied.") }
        catch { setStatus("Select and copy the request above.") }
      }}>Copy meal request</Button>
      <p role="status">{candidates.length ? status : "No unplanned matches."}</p>
      <Textarea aria-label="Meal recommendation JSON" maxLength={8000} value={answer}
        placeholder="Paste the JSON answer for review" onChange={e => setAnswer(e.target.value)} />
      {answer && !proposal && <p role="alert">Check the JSON, schedule and recipe revision against the current request.</p>}
      {proposal && <>
        <p className="break-words"><strong>{proposal.recipe.name}</strong> · {proposal.reason}</p>
        <Button disabled={pending} onClick={() => add(proposal.recipe.id)}>Add {proposal.recipe.name} to plan</Button>
      </>}
    </div>}
  </details>
}
