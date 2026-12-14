'use client'
import { readBook } from '../recipes/book'
import { cookedMeals, decodePlan, storageKey } from '../planner/plan'
import Link from 'next/link'
import { useState, useEffect, useRef } from 'react'
import { Icon } from '../../icon'
import { Photo } from '../../photo'
import { calendar, midnight, groupMeals, type Meal } from './calendar'
import type { Titles } from './reads'
import './journal.css'

const short = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const full = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const weekday = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})
async function read<T>(owner: string, query: URLSearchParams, signal: AbortSignal): Promise<T> {
  const response = await fetch('/recipes/journal?' + query, {
    headers: { 'x-kitchen': owner },
    cache: 'no-store',
    signal,
  })
  if (!response.ok) throw Error('Journal unavailable')
  return response.json()
}

export function Journal({ owner }: { owner: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="journal-open"
        ref={trigger}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true)
          dialog.current?.showModal()
        }}
      >
        <Icon name="book" />
        Kitchen Journal
      </button>
      <dialog
        ref={dialog}
        className="journal"
        aria-labelledby="journal-heading"
        onClose={() => {
          setOpen(false)
          trigger.current?.focus()
        }}
      >
        <div className="journal-top">
          <h2 id="journal-heading">Kitchen Journal</h2>
          <button aria-label="Close Kitchen Journal" onClick={() => dialog.current?.close()}>
            ×
          </button>
        </div>
        {open && <JournalBody owner={owner} />}
      </dialog>
    </>
  )
}

function JournalBody({ owner }: { owner: string }) {
  const [today, setToday] = useState(() => midnight(new Date()).getTime())
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let timer: number
    function schedule() {
      clearTimeout(timer)
      const now = new Date()
      setToday(midnight(now).getTime())
      timer = window.setTimeout(schedule, midnight(now, 1).getTime() - now.getTime() + 50)
    }
    timer = window.setTimeout(schedule, midnight(new Date(), 1).getTime() - Date.now() + 50)
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener('pageshow', schedule)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
      window.removeEventListener('pageshow', schedule)
    }
  }, [])
  return (
    <Timeline
      key={today + '-' + attempt}
      today={today}
      owner={owner}
      retry={() => retry((n) => n + 1)}
    />
  )
}

function Timeline({ today, owner, retry }: { today: number; owner: string; retry: () => void }) {
  const [weeks, setWeeks] = useState<ReturnType<typeof groupMeals> | null>(null)
  const [failed, setFailed] = useState(false)
  const [selected, select] = useState(6)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const first = await read<number>(owner, new URLSearchParams({ read: 'settings' }), signal)
      const range = calendar(new Date(today), first)
      const events = await read<Meal[]>(
        owner,
        new URLSearchParams({
          read: 'events',
          from: range.start.toISOString(),
          to: range.end.toISOString(),
        }),
        signal
      )
      if (owner === 'sample')
        events.push(
          ...cookedMeals(decodePlan(localStorage.getItem(storageKey))),
          ...readBook().events
        )
      if (!signal.aborted) setWeeks(groupMeals(range, events))
    }
    load().catch(() => {
      if (!signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [owner, today])
  if (failed)
    return (
      <p role="alert">
        Couldn’t load cooking history. <button onClick={retry}>Retry</button>
      </p>
    )
  if (!weeks) return <p role="status">Opening your journal…</p>
  const total = weeks.reduce((n, w) => n + w.items.length, 0)
  const days = new Set(
    weeks.flatMap((w) => w.items.map((m) => midnight(new Date(m.at)).getTime()))
  ).size
  const peak = Math.max(1, ...weeks.map((w) => w.items.length))
  const week = weeks[selected]
  return (
    <>
      <div className="journal-panel">
        <div className="journal-total">
          <b>{total}</b>
          <span>
            {total === 1 ? 'Meal' : 'Meals'} in the last seven weeks
            {days > 0 && <em>Cooked on {days} {days === 1 ? 'day' : 'days'}</em>}
          </span>
        </div>
        <div className="journal-chart" role="group" aria-label="Cooking by week">
          {weeks.map((w, i) => (
            <button
              key={i}
              aria-pressed={selected === i}
              aria-label={
                'Week of ' +
                full.format(w.start) +
                ', ' +
                w.items.length +
                (w.items.length === 1 ? ' meal' : ' meals')
              }
              onClick={() => select(i)}
            >
              <strong>{w.items.length}</strong>
              <i style={{ height: Math.max(4, (78 * w.items.length) / peak) }} />
              <span>{short.format(w.start)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="journal-week" aria-live="polite" aria-atomic="true">
        <h3>
          {selected === 6
            ? 'This week'
            : short.format(week.start) + ' – ' + short.format(midnight(week.end, -1))}
        </h3>
        <span>
          {week.items.length} {week.items.length === 1 ? 'meal' : 'meals'}
        </span>
      </div>
      <Week key={selected} items={week.items} owner={owner} />
    </>
  )
}
function Week({ items, owner }: { items: Meal[]; owner: string }) {
  const [titles, setTitles] = useState<Titles | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const ids = [...new Set(items.flatMap((item) => (item.recipe ? [item.recipe] : [])))].sort()
      const result: Titles = {}
      for (let i = 0; i < ids.length; i += 50) {
        const params = new URLSearchParams({ read: 'titles' })
        for (const id of ids.slice(i, i + 50)) params.append('id', id)
        Object.assign(result, await read<Titles>(owner, params, controller.signal))
      }
      if (owner === 'sample')
        for (const r of readBook().saved)
          if (ids.includes(r.id)) result[r.id] = { name: r.name, photo: r.photo }
      if (!controller.signal.aborted) setTitles(result)
    }
    load().catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [owner, items, attempt])
  const ready = titles !== null
  if (!items.length) return <p className="journal-empty">No meals recorded this week.</p>
  return (
    <>
      {failed && (
        <p role="alert">
          Couldn’t load recipe titles.{' '}
          <button
            onClick={() => {
              setFailed(false)
              retry((n) => n + 1)
            }}
          >
            Retry
          </button>
        </p>
      )}
      <ul className="journal-meals">
        {items.map((item) => {
          const title = item.recipe ? titles?.[item.recipe] : undefined
          const date = <time dateTime={item.at}>{weekday.format(new Date(item.at))}</time>
          return (
            <li key={item.id}>
              {title ? (
                <Link prefetch={false} href={'/recipes/' + item.recipe}>
                  <Photo index={title.photo} />
                  <div>
                    {date}
                    <strong>{title.name}</strong>
                  </div>
                  <Icon name="arrow" />
                </Link>
              ) : (
                <div>
                  <Photo index={null} />
                  <div>
                    {date}
                    <em>
                      {!item.recipe || ready
                        ? 'Recipe unavailable'
                        : failed
                        ? 'Title lookup failed'
                        : 'Loading title…'}
                    </em>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}
