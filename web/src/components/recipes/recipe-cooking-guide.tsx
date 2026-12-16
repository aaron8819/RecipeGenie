"use client"

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react"
import { ChefHat, Timer } from "lucide-react"
import { Dialog, DialogContent, DialogTitle, DialogTrigger, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"

interface CookingProps {
  selectedStep?: number | null
  title: string
  progressKey: string
  yieldLabel: string
  servings: number
  onRestoreYield: (yieldValue: number) => void
  steps: { label: string | null; text: string; content?: ReactNode }[]
  ingredients: ReactNode
  pending: boolean
  onFinish: () => Promise<boolean>
}

interface Progress {
  index: number
  end: number | null
}

function timerSuggestion(text: string) {
  const match = text.match(/(?:^|\s)(\d{1,3})\s*(?:to\s*\d+|[–-]\s*\d+)?\s*min(?:ute)?s?\b/i)
  return Number(match?.[1]) || 5
}

function Countdown({ end }: { end: number }) {
  const [remaining, setRemaining] = useState<number>()
  useEffect(() => {
    const update = () => setRemaining(Math.max(0, Math.ceil((end - Date.now()) / 1000)))
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [end])
  if (remaining === undefined) return null
  if (!remaining) return <strong role="alert">Time’s up</strong>
  return <span role="timer" className="tabular-nums">{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</span>
}

// Store only progress and the absolute deadline. Recipe content stays in the query cache.
export function RecipeCookingGuide({ selectedStep, title, steps, ingredients, progressKey, yieldLabel, servings, onRestoreYield, pending, onFinish }: CookingProps) {
  const [open, setOpen] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState(false)
  const [temporary, setTemporary] = useState(false)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const busy = useRef(false)
  const stepCount = steps.length
  const restoreYield = useEffectEvent(onRestoreYield)
  useEffect(() => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(progressKey) ?? "null")
      if (stored && Number.isInteger(stored.index) && stored.index >= 0 && stored.index < stepCount &&
          (stored.end === null || Number.isSafeInteger(stored.end))) {
        setProgress({ index: stored.index, end: stored.end })
        if (Number.isInteger(stored.servings) && stored.servings >= 1 && stored.servings <= 100) {
          restoreYield(stored.servings)
        }
      }
    } catch {
      setTemporary(true)
    }
  }, [progressKey, stepCount])

  function save(value: Progress | null) {
    setProgress(value)
    try {
      if (value) sessionStorage.setItem(progressKey, JSON.stringify({ ...value, servings }))
      else sessionStorage.removeItem(progressKey)
    } catch {
      setTemporary(true)
    }
  }

  const { index, end } = progress ?? { index: 0, end: null }
  const step = steps[index]
  if (!step) return null

  async function finish() {
    if (busy.current || pending) return
    busy.current = true
    setError(false)
    try {
      if (await onFinish()) {
        save(null)
        setOpen(false)
      } else {
        setError(true)
      }
    } finally {
      busy.current = false
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => {
      if (busy.current) return
      if (next) save(progress ?? { index: (selectedStep ?? 1) - 1, end: null })
      setOpen(next)
    }}>
      <DialogTrigger asChild>
        <Button className="detail-cook-trigger recipe-detail-print-hidden mt-4 gap-2 rounded-full px-5" type="button">
          <ChefHat className="h-5 w-5" />{progress ? "Resume cooking" : selectedStep ? `Start at step ${selectedStep}` : "Start cooking"}
          {end && !open ? <Countdown end={end} /> : null}
        </Button>
      </DialogTrigger>
      <DialogContent className="cooking-guide" onOpenAutoFocus={event => {
        event.preventDefault()
        titleRef.current?.focus()
      }}>
        <header>
          <DialogTitle ref={titleRef} tabIndex={-1} className="pr-12 text-xl outline-none">{title}</DialogTitle>
          <DialogDescription>{yieldLabel} · Step {index + 1} of {steps.length}</DialogDescription>
          <progress aria-label="Cooking progress" value={index + 1} max={steps.length} />
        </header>
        <div className="cooking-stage" key={index}>
          <div aria-live="polite" aria-atomic="true">
            <p className="detail-eyebrow">{step.label ? step.label + " · " : ""}Step {index + 1}</p>
            <p className="cooking-direction">{step.content ?? step.text}</p>
          </div>
          {end ? (
            <div className="cooking-clock">
              <Timer aria-hidden /> <Countdown end={end} />
              <Button variant="outline" onClick={() => save({ index, end: null })}>Cancel timer</Button>
            </div>
          ) : (
            <form className="cooking-clock" onSubmit={event => {
              event.preventDefault()
              const minutes = Number(new FormData(event.currentTarget).get("minutes"))
              if (minutes >= 1 && minutes <= 999) save({ index, end: Date.now() + minutes * 60000 })
            }}>
              <label><input aria-label="Timer minutes" name="minutes" type="number" inputMode="numeric" min={1} max={999}
                required defaultValue={timerSuggestion(step.text)} /> min</label>
              <Button variant="outline" type="submit"><Timer aria-hidden />Start timer</Button>
            </form>
          )}
          <p className="mb-5 text-sm text-muted-foreground">On-screen timer only. Keep this tab open.</p>
          <details>
            <summary>Ingredients · {yieldLabel}</summary>
            {ingredients}
          </details>
          {temporary && <p role="status">Progress lasts until you leave this page.</p>}
          {error && <p role="alert">Couldn’t confirm this meal. Check the Journal before retrying.</p>}
        </div>
        <footer>
          <Button variant="ghost" disabled={pending} onClick={() => { save(null); setOpen(false) }}>End session</Button>
          <Button variant="outline" disabled={!index || pending} onClick={() => save({ index: index - 1, end })}>Back</Button>
          {index < steps.length - 1
            ? <Button onClick={() => save({ index: index + 1, end })}>Next step</Button>
            : <Button disabled={pending} onClick={() => void finish()}>Mark made</Button>}
        </footer>
      </DialogContent>
    </Dialog>
  )
}
