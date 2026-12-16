import { useEffect, useState, type ReactNode } from "react"
import { Timer } from "lucide-react"

export type CookingTimer = {
  name: string
  seconds: number
  end: number | null
  paused: number | null
}

export function newTimer(name: string, seconds: number): CookingTimer {
  return { name, seconds, end: Date.now() + seconds * 1000, paused: null }
}

export function restoreTimers(stored: { timers?: unknown; end?: unknown }): CookingTimer[] {
  if (Array.isArray(stored.timers)) {
    return stored.timers.filter(
      (t) =>
        t &&
        typeof t.name === "string" &&
        Number.isSafeInteger(t.seconds) &&
        t.seconds > 0 &&
        ((Number.isSafeInteger(t.end) && t.paused === null) ||
          (t.end === null && Number.isSafeInteger(t.paused) && t.paused > 0))
    )
  }
  // Older sessions saved only the deadline, not the original length.
  if (typeof stored.end === "number" && Number.isSafeInteger(stored.end)) {
    const seconds = Math.max(1, Math.ceil((stored.end - Date.now()) / 1000))
    return [{ name: "Timer", seconds, end: stored.end, paused: null }]
  }
  return []
}

function remaining(t: CookingTimer) {
  return t.paused ?? Math.max(0, Math.ceil(((t.end ?? 0) - Date.now()) / 1000))
}

function useTimerClock(timers: CookingTimer[]) {
  const [, tick] = useState(0)
  useEffect(() => {
    const running = () => timers.some((t) => t.end !== null && remaining(t) > 0)
    if (!running()) return
    const id = window.setInterval(() => {
      tick((n) => n + 1)
      if (!running()) window.clearInterval(id)
    }, 1000)
    return () => window.clearInterval(id)
  }, [timers])
}

export function TimerSummary({ timers }: { timers: CookingTimer[] }) {
  useTimerClock(timers)
  const expired = timers.filter((t) => !remaining(t)).sort((a, b) => (a.end ?? 0) - (b.end ?? 0))
  const next = timers
    .filter((t) => remaining(t))
    .sort((a, b) => (a.end ?? Infinity) - (b.end ?? Infinity))[0]
  return (
    <>
      <Timer aria-hidden />
      {expired.length > 0 && (
        <strong role="alert">
          Time’s up · {expired.at(-1)?.name}
          {expired.length > 1 && " (" + expired.length + " done)"}
        </strong>
      )}
      {next && <Countdown timer={next} />}
      {timers.length > 1 ? timers.length + " timers" : "Manage timer"}
    </>
  )
}

function Countdown({ timer }: { timer: CookingTimer }) {
  const seconds = remaining(timer)
  if (!seconds) return <strong role="alert">Time’s up</strong>
  return (
    <span role="timer" className="tabular-nums">
      {timer.paused ? "Paused · " : ""}
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  )
}

// Parse once for both the quick start and the custom timer default.
function* durations(text: string) {
  const pattern =
    /(?<![\d./:])\b([1-9]\d{0,2})(\s*(?:to|[–—-])\s*\d+)?\s*(minutes?|mins?|hours?|hrs?|seconds?|secs?)\b(?:[ ,]+(?:and\s+)?(\d{1,2})\s*(minutes?|mins?|seconds?|secs?)\b)?/gi
  const multiplier = (unit: string) => (/^h/i.test(unit) ? 3600 : /^m/i.test(unit) ? 60 : 1)
  for (const match of text.matchAll(pattern)) {
    const [, value, range, unit, extra, extraUnit] = match
    const seconds =
      Number(value) * multiplier(unit) + (extra ? Number(extra) * multiplier(extraUnit) : 0)
    const label = range ? value + " " + unit : match[0]
    yield { match, seconds, label, range }
  }
}

export function suggestedMinutes(text: string) {
  for (const { seconds } of durations(text)) {
    if (seconds % 60 === 0 && seconds <= 999 * 60) return seconds / 60
  }
  return 5
}

// Never insert timers inside scaled quantity spans.
export function timedText(text: string, start: (seconds: number, label: string) => void) {
  const parts: ReactNode[] = []
  let cursor = 0
  for (const { match, seconds, label, range } of durations(text)) {
    parts.push(
      text.slice(cursor, match.index),
      <button
        type="button"
        key={match.index}
        className="cook-duration"
        aria-label={"Start timer for " + label}
        onClick={() => start(seconds, label)}
      >
        <Timer aria-hidden />
        {match[0]}
        {range && <small> (timer: {label})</small>}
      </button>
    )
    cursor = match.index + match[0].length
  }
  parts.push(text.slice(cursor))
  return parts
}

export function TimerPanel({
  timers,
  change,
  suggested,
}: {
  timers: CookingTimer[]
  change: (timers: CookingTimer[]) => void
  suggested: number
}) {
  useTimerClock(timers)
  const [invalid, setInvalid] = useState(false)
  return (
    <>
      <p className="cook-muted">On-screen timers only. Keep this tab open.</p>
      {timers.map((timer, index) => {
        const update = (next: CookingTimer) => change(timers.map((t) => (t === timer ? next : t)))
        return (
          <section key={index} className="cook-card cook-timer" aria-label={timer.name}>
            <h3>{timer.name}</h3>
            <Countdown timer={timer} />
            <div className="cook-row">
              <button
                disabled={!remaining(timer)}
                onClick={() => {
                  const left = remaining(timer)
                  if (!left) return
                  update(
                    timer.paused
                      ? { ...timer, paused: null, end: Date.now() + left * 1000 }
                      : { ...timer, paused: left, end: null }
                  )
                }}
              >
                {timer.paused ? "Resume" : "Pause"}
              </button>
              <button onClick={() => update(newTimer(timer.name, timer.seconds))}>Restart</button>
              <button onClick={() => change(timers.filter((t) => t !== timer))}>
                Cancel timer
              </button>
            </div>
          </section>
        )
      })}
      <form
        className="cook-card cook-custom"
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          const duration = Number(data.get("minutes")) * 60 + Number(data.get("seconds"))
          setInvalid(!duration)
          if (!duration) return
          change([
            ...timers,
            newTimer(String(data.get("name")).trim() || "Timer " + (timers.length + 1), duration),
          ])
          event.currentTarget.reset()
        }}
      >
        <h3>New timer</h3>
        <input
          name="name"
          aria-label="Timer name"
          placeholder="Timer name (optional)"
          maxLength={36}
        />
        <div className="cook-row">
          <label>
            <input
              name="minutes"
              aria-label="Timer minutes"
              min={0}
              max={999}
              type="number"
              inputMode="numeric"
              defaultValue={suggested}
            />{" "}
            min
          </label>
          <label>
            <input
              name="seconds"
              aria-label="Timer seconds"
              min={0}
              max={59}
              type="number"
              inputMode="numeric"
              defaultValue={0}
            />{" "}
            sec
          </label>
        </div>
        {invalid && <p role="alert">Enter at least one second.</p>}
        <button className="cook-primary" type="submit">
          Start timer
        </button>
      </form>
    </>
  )
}
