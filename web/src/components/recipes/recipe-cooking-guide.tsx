"use client"

import { Fragment, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react"
import { ArrowLeft, ArrowRight, ChefHat, Timer, Type } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { CookingWakeLock } from "./cooking-wake-lock"
import {
  TimerSummary,
  suggestedMinutes,
  newTimer,
  restoreTimers,
  timedText,
  TimerPanel,
  type CookingTimer,
} from "./cooking-timers"

type Portions = Map<number, string | null>
interface CookingProps {
  selectedStep: number | null
  onStepChange: (step: number | null) => void
  photo?: ReactNode
  title: string
  progressKey: string
  checklist?: boolean
  checked?: ReadonlySet<string>
  onRestoreChecklist?: (enabled: boolean, items: string[]) => void
  yieldLabel: string
  servings: number
  onRestoreYield: (yieldValue: number) => void
  steps: {
    label: string | null
    text: string
    content: ReactNode[]
    ingredients: Portions
    writtenIngredients?: { name: string; quantity: string }[]
  }[]
  ingredients: ReactNode
  renderIngredients: (portions: Portions) => ReactNode
  pending: boolean
  onFinish: () => Promise<boolean>
}

type Progress = { index: number; timers: CookingTimer[] }
const sizes = ["Compact", "Standard", "Large", "Extra large"]
const panels = {
  steps: "All steps",
  ingredients: "All ingredients",
  timers: "Timers",
  size: "Reading size",
}
type Panel = keyof typeof panels

export function RecipeCookingGuide({
  selectedStep,
  onStepChange,
  title,
  photo,
  steps,
  ingredients,
  renderIngredients,
  progressKey,
  checklist,
  checked,
  onRestoreChecklist,
  yieldLabel,
  servings,
  onRestoreYield,
  pending,
  onFinish,
}: CookingProps) {
  const [open, setOpen] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [size, setSize] = useState(1)
  const [error, setError] = useState(false)
  const [temporary, setTemporary] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const busy = useRef(false)
  const touch = useRef<React.Touch | null>(null)
  const count = steps.length
  const restore = useEffectEvent((stored: Progress, yieldValue: number, enabled: boolean, items: unknown) => {
    if (Array.isArray(items) && items.every(key => typeof key === "string" && /^\d+:\d+$/.test(key))) {
      onRestoreChecklist?.(enabled === true, items)
    }
    setProgress(stored)
    onStepChange(stored.index + 1)
    if (Number.isInteger(yieldValue) && yieldValue >= 1 && yieldValue <= 100)
      onRestoreYield(yieldValue)
  })
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(progressKey) ?? sessionStorage.getItem(progressKey) ?? "null")
      if (stored && Number.isInteger(stored.index) && stored.index >= 0 && stored.index < count) {
        restore({ index: stored.index, timers: restoreTimers(stored) }, stored.servings, stored.checklist, stored.checked)
        localStorage.setItem(progressKey, JSON.stringify(stored))
        sessionStorage.removeItem(progressKey)
      }
      const preference = Number(sessionStorage.getItem("rg-cook-size") ?? 1)
      if (sizes[preference]) setSize(preference)
    } catch {
      setTemporary(true)
    }
  }, [progressKey, count])

  function save(value: Progress | null) {
    setProgress(value)
    try {
      if (value) localStorage.setItem(progressKey, JSON.stringify({
        ...value, servings, checklist, checked: checked ? [...checked] : [],
      }))
      else {
        localStorage.removeItem(progressKey)
        sessionStorage.removeItem(progressKey)
      }
    } catch {
      setTemporary(true)
    }
  }
  const { index, timers } = progress ?? { index: 0, timers: [] }
  const step = steps[index]
  const syncProgress = useEffectEvent(() => {
    if (progress) save(progress)
  })
  useEffect(() => {
    syncProgress()
  }, [servings, checklist, checked])
  useEffect(() => {
    if (open) heading.current?.focus({ preventScroll: true })
  }, [index, panel, open])
  if (!step) return null

  function move(next: number) {
    if (busy.current || pending || !steps[next]) return
    save({ index: next, timers })
    onStepChange(next + 1)
    setPanel(null)
    setError(false)
  }
  function endSession() {
    save(null)
    setError(false)
    onStepChange(null)
    setOpen(false)
  }
  async function finish() {
    if (busy.current || pending) return
    busy.current = true
    setError(false)
    try {
      if (await onFinish()) endSession()
      else setError(true)
    } catch {
      setError(true)
    } finally {
      busy.current = false
    }
  }
  function start(seconds: number, label: string) {
    save({ index, timers: [...timers, newTimer("Step " + (index + 1) + " · " + label, seconds)] })
  }
  const prefix = /^([^:\n]{2,50}):\s+(?=\S)/.exec(step.text)
  const hasTitle =
    prefix && typeof step.content[0] === "string" && step.content[0].startsWith(prefix[0])
  const timer = timers.length > 0 ? <TimerSummary timers={timers} /> : null
  const activeIndex = selectedStep ? selectedStep - 1 : index
  const action = progress
    ? "Resume cooking"
    : selectedStep
    ? "Start at step " + selectedStep
    : "Start cooking"

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy.current) return
        if (next) {
          setPanel(null)
          move(activeIndex)
        }
        setOpen(next)
      }}
    >
      <div className="detail-cook-actions recipe-detail-print-hidden">
        {timer && !open && (
          <button
            className="cook-banner"
            onClick={() => {
              save({ index: activeIndex, timers })
              setPanel("timers")
              setOpen(true)
            }}
          >
            {timer}
          </button>
        )}
        <DialogTrigger asChild>
          <Button
            className="detail-cook-trigger gap-2 rounded-full px-5"
            type="button"
            aria-label={action}
            aria-description={progress ? "Step " + (activeIndex + 1) : undefined}
          >
            <ChefHat aria-hidden />
            {action}
            {progress && " · Step " + (activeIndex + 1)}
          </Button>
        </DialogTrigger>
      </div>
      <DialogContent
        className="cooking-guide"
        hideCloseButton
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          heading.current?.focus()
        }}
        onKeyDown={(event) => {
          if (event.defaultPrevented || panel || event.altKey || event.ctrlKey || event.metaKey)
            return
          if (event.key === "ArrowLeft") move(index - 1)
          if (event.key === "ArrowRight") move(index + 1)
        }}
        onEscapeKeyDown={(event) => {
          if (panel) {
            event.preventDefault()
            setPanel(null)
          }
        }}
      >
        <header>
          <div className="cook-row cook-top">
            {!panel && index === 0 && photo && (
              <div className="cook-photo" aria-hidden="true">
                {photo}
              </div>
            )}
            <button disabled={pending} onClick={() => (panel ? setPanel(null) : setOpen(false))}>
              <ArrowLeft aria-hidden />
              {panel ? "Back to step" : "Recipe"}
            </button>
            <CookingWakeLock />
          </div>
          <DialogTitle className="sr-only">{title}</DialogTitle>
          <DialogDescription className="sr-only">
            {yieldLabel} · Step {index + 1} of {count}
          </DialogDescription>
          {!panel && (
            <>
              <div className="cook-row cook-tools">
                <span>
                  Step {index + 1} of {count}
                </span>
                <button aria-label="Reading size" onClick={() => setPanel("size")}>
                  <Type aria-hidden />
                </button>
                <button aria-label="Timers" onClick={() => setPanel("timers")}>
                  <Timer aria-hidden />
                </button>
                <button onClick={() => setPanel("steps")}>All steps</button>
              </div>
              <div
                role="progressbar"
                aria-label="Cooking progress"
                aria-valuenow={index + 1}
                aria-valuemin={0}
                aria-valuemax={count}
                className="cook-progress"
              >
                {steps.map((_, i) => (
                  <span key={i} data-lit={i <= index} />
                ))}
              </div>
            </>
          )}
        </header>
        <div
          key={panel ?? index}
          className="cooking-stage"
          data-size={size}
          onTouchStart={(event) => {
            touch.current = !panel && event.touches.length === 1 ? event.touches[0] : null
          }}
          onTouchEnd={(event) => {
            const from = touch.current
            touch.current = null
            if (!from || panel || event.changedTouches.length !== 1) return
            const dx = event.changedTouches[0].clientX - from.clientX
            const dy = event.changedTouches[0].clientY - from.clientY
            if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2)
              move(index + (dx < 0 ? 1 : -1))
          }}
        >
          <h2 ref={heading} tabIndex={-1}>
            {panel ? panels[panel] : hasTitle ? prefix[1] : step.label || "Step " + (index + 1)}
          </h2>
          {!panel && (
            <>
              <p aria-live="polite" className="cooking-direction">
                {step.content.map((part, i) => (
                  <Fragment key={i}>
                    {typeof part === "string"
                      ? timedText(i === 0 && hasTitle ? part.slice(prefix[0].length) : part, start)
                      : part}
                  </Fragment>
                ))}
              </p>
              {(step.ingredients.size > 0 || !!step.writtenIngredients?.length) && (
                <details className="cook-card" open>
                  <summary>Ingredients · {yieldLabel}</summary>
                  {step.ingredients.size > 0 && renderIngredients(step.ingredients)}
                  {!!step.writtenIngredients?.length && (
                    <section className="detail-ingredient-group">
                      <ul>
                        {step.writtenIngredients.map(({ name, quantity }, i) => (
                          <li key={i}>
                            <div>
                              <span className="detail-amount">{quantity}</span>
                              <span className="detail-ingredient-name">{name}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </details>
              )}
              <button className="cook-list-link" onClick={() => setPanel("ingredients")}>
                View full ingredient list <ArrowRight aria-hidden />
              </button>
            </>
          )}
          {panel === "ingredients" && (
            <>
              <p className="cook-muted">{yieldLabel}</p>
              {ingredients}
            </>
          )}
          {panel === "steps" && (
            <ol>
              {steps.map((item, i) => (
                <li key={i}>
                  <button
                    className="cook-option"
                    aria-current={i === index ? "step" : undefined}
                    onClick={() => move(i)}
                  >
                    <b>{i + 1}</b>
                    <span>{item.content}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
          {panel === "size" &&
            sizes.map((name, i) => (
              <button
                className="cook-option"
                key={name}
                data-size={i}
                aria-pressed={size === i}
                onClick={() => {
                  setSize(i)
                  setPanel(null)
                  try {
                    sessionStorage.setItem("rg-cook-size", String(i))
                  } catch {
                    setTemporary(true)
                  }
                }}
              >
                {name}
              </button>
            ))}
          {panel === "timers" && (
            <TimerPanel
              timers={timers}
              change={(next) => save({ index, timers: next })}
              suggested={suggestedMinutes(step.text)}
            />
          )}
          {temporary && <p role="status">Progress lasts until you leave this page.</p>}
          {error && (
            <p role="alert">Couldn’t confirm this meal. Check the Journal before retrying.</p>
          )}
        </div>
        <footer>
          {timer && panel !== "timers" && (
            <button className="cook-banner" onClick={() => setPanel("timers")}>
              {timer}
            </button>
          )}
          <div className="cook-row">
            {panel ? (
              <>
                {panel === "steps" && (
                  <button disabled={pending} onClick={endSession}>
                    End session
                  </button>
                )}
                <button className="cook-primary" onClick={() => setPanel(null)}>
                  Back to cooking
                </button>
              </>
            ) : (
              <>
                <button
                  className="cook-secondary"
                  disabled={pending}
                  onClick={() => (index ? move(index - 1) : setOpen(false))}
                >
                  {index ? "Previous" : "Exit"}
                </button>
                {index < count - 1 ? (
                  <button className="cook-primary" onClick={() => move(index + 1)}>
                    Next step <ArrowRight aria-hidden />
                  </button>
                ) : (
                  <button className="cook-primary" disabled={pending} onClick={() => void finish()}>
                    Mark made
                  </button>
                )}
              </>
            )}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  )
}
