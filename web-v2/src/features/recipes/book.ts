'use client'
import { useState, useSyncExternalStore } from 'react'
import { recipes } from '../../fixtures/recipes'
import { cookedMeals, decodePlan, storageKey } from '../planner/plan'
import { findRecipe, uuid } from './collection'
import type { Recipe } from './model'
import { toLocalNoonISOString } from '../../lib/planner-utils'

const key = 'recipe-genie:sample:cookbook:v1'
type EventRow = { id: number; at: string; recipe: string }
type Book = { saved: Recipe[]; archived: string[]; events: EventRow[] }
function snapshot() {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return '!'
  }
}
export function readBook(raw = snapshot()): Book {
  if (!raw) return { saved: [], archived: [], events: [] }
  const b: Book = JSON.parse(raw)
  if (
    !Array.isArray(b.saved) ||
    !Array.isArray(b.archived) ||
    !Array.isArray(b.events) ||
    new Set(b.saved.map((r) => r.id)).size !== b.saved.length ||
    b.saved.some(
      (r) =>
        !findRecipe([r], r.id) ||
        typeof r.description !== 'string' ||
        !Array.isArray(r.notes) ||
        r.notes.some((n) => typeof n !== 'string') ||
        (r.source && !/^https?:\/\//i.test(r.source))
    ) ||
    b.archived.some((id) => !uuid.test(id)) ||
    b.events.some(
      (e) =>
        !Number.isSafeInteger(e.id) || !uuid.test(e.recipe) || !Number.isFinite(Date.parse(e.at))
    )
  )
    throw Error('Invalid recipe box')
  return b
}
function subscribe(refresh: () => void) {
  const types = ['storage', 'sample-book', 'sample-plan', 'pageshow']
  types.forEach((t) => window.addEventListener(t, refresh))
  return () => types.forEach((t) => window.removeEventListener(t, refresh))
}
function planSnapshot() {
  try {
    return localStorage.getItem(storageKey) ?? ''
  } catch {
    return ''
  }
}
const server = () => ''
export function useBook() {
  const saved = useSyncExternalStore(subscribe, snapshot, () => undefined)
  const raw = saved ?? ''
  const plan = useSyncExternalStore(subscribe, planSnapshot, server)
  const [notice, setNotice] = useState<{ message: string; before: string; after: string }>()
  const [error, setError] = useState('')
  let b: Book
  try {
    b = readBook(raw)
  } catch {
    return {
      error: 'Couldn’t read this browser’s recipe box. Saved data was left untouched.',
    } as const
  }
  const events = b.events.slice()
  try {
    events.push(...cookedMeals(decodePlan(plan)))
  } catch {
    /* The planner reports its own storage failures. */
  }
  const all = [...b.saved, ...recipes.filter((r) => !b.saved.some((s) => s.id === r.id))]
  const ranked = all.map((r) => {
    const cooked = events.filter((e) => e.recipe === r.id)
    return {
      ...r,
      timesMade: r.timesMade + cooked.length,
      lastMade:
        cooked
          .map((e) => e.at)
          .concat(r.lastMade ?? '')
          .sort()
          .at(-1) || null,
    }
  })
  function write(next: string) {
    if (raw !== snapshot()) {
      setError('Recipes changed in another tab. Reopen and try again.')
      return false
    }
    try {
      readBook(next)
      localStorage.setItem(key, next)
    } catch {
      setError('Unable to save. Check recipe details and browser storage.')
      return false
    }
    setError('')
    window.dispatchEvent(new Event('sample-book'))
    return true
  }
  function commit(next: Book, message: string) {
    const after = JSON.stringify(next)
    if (!write(after)) return false
    setNotice({ before: raw, after, message })
    return true
  }
  function save(r: Recipe, message: string) {
    const i = b.saved.findIndex((s) => s.id === r.id)
    const saved = b.saved.slice()
    if (i < 0) saved.unshift(r)
    else saved[i] = r
    return commit({ ...b, saved }, message)
  }
  return {
    all,
    ranked,
    ready: saved !== undefined,
    book: b,
    raw,
    error,
    save,
    favorite: (r: Recipe) =>
      save(
        { ...r, favorite: !r.favorite },
        r.favorite ? 'Removed from favorites' : 'Added to favorites'
      ),
    made: (r: Recipe) =>
      commit(
        {
          ...b,
          events: [
            ...b.events,
            {
              id: Math.max(Date.now(), (b.events.at(-1)?.id ?? 0) + 1),
              at: toLocalNoonISOString(new Date()),
              recipe: r.id,
            },
          ],
        },
        'Added to Kitchen Journal'
      ),
    archive: (id: string) => {
      const undo = b.archived.includes(id)
      return commit(
        { ...b, archived: undo ? b.archived.filter((x) => x !== id) : [...b.archived, id] },
        undo ? 'Recipe restored' : 'Recipe archived'
      )
    },
    message: notice?.after === raw ? notice.message : '',
    dismiss: () => {
      setNotice(undefined)
      setError('')
    },
    undo: () => {
      if (notice?.after === raw && write(notice.before)) setNotice(undefined)
    },
  }
}
export type Box = Extract<ReturnType<typeof useBook>, { book: Book }>
