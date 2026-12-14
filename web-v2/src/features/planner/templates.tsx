'use client'
import { useRef, useState, useSyncExternalStore } from 'react'
import { capture, preview, decodeTemplates, type Template } from './weeks'
import type { Summary } from '../recipes/model'
import type { Plan, Change } from './plan'
import { dayOf } from '../../lib/planner-utils'
const key = 'recipe-genie:sample:templates:v1'
function snapshot() {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return '!'
  }
}
function subscribe(refresh: () => void) {
  window.addEventListener('storage', refresh)
  window.addEventListener('templates', refresh)
  return () => {
    window.removeEventListener('storage', refresh)
    window.removeEventListener('templates', refresh)
  }
}
export function Templates({
  days,
  plan,
  today,
  recipes,
  change,
  title,
  error,
}: {
  days: string[]
  plan: Plan
  today: string
  recipes: Summary[]
  change: (action: Change, message: string) => boolean
  title: string
  error: string
}) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => '')
  const modal = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [selected, select] = useState('')
  const [notice, setNotice] = useState('')
  let list: Template[]
  try {
    list = decodeTemplates(raw)
  } catch {
    return <p role="alert">Saved templates unavailable. Your weeks are unchanged.</p>
  }
  const current = capture(plan, days)
  const chosen = list.find((t) => t.name === selected) ?? list[0]
  const rows = chosen ? preview(chosen, days, plan, recipes, today) : []
  const additions = rows.filter((m) => !m.reason)
  function store(next: Template[], message: string) {
    if (snapshot() !== raw) {
      setNotice('Templates changed. Try again.')
      return false
    }
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      setNotice('Couldn’t save. Check browser storage.')
      return false
    }
    window.dispatchEvent(new Event('templates'))
    setNotice(message)
    return true
  }
  return (
    <>
      <button
        className="plan-text template-open"
        onClick={() => {
          setNotice('')
          modal.current?.showModal()
        }}
      >
        Week templates{list.length ? ' · ' + list.length : ''}
      </button>
      <dialog ref={modal} aria-label="Week templates" className="plan-dialog template-dialog">
        <div className="plan-line">
          <h2>Week templates</h2>
          <button className="plan-close" aria-label="Close" onClick={() => modal.current?.close()}>
            ×
          </button>
        </div>
        <p>{title}</p>
        {current.length > 0 ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const label = name.trim()
              if (!label) return
              if (list.some((t) => t.name.toLowerCase() === label.toLowerCase())) {
                setNotice('That name is already in use.')
                return
              }
              if (
                store(
                  [...list, { name: label, meals: current }],
                  'Week saved without cooking history.'
                )
              ) {
                select(label)
                setName('')
              }
            }}
          >
            <label>
              Save this week
              <input
                maxLength={60}
                placeholder="Weeknight favorites"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button className="plan-primary" disabled={!name.trim()}>
              Save template
            </button>
          </form>
        ) : (
          <p>Plan a meal to save this week.</p>
        )}
        {notice && <p role="status">{notice}</p>}
        {chosen && (
          <>
            <label>
              Use a saved week
              <select
                value={chosen.name}
                onChange={(e) => {
                  select(e.target.value)
                  setNotice('')
                }}
              >
                {list.map((t) => (
                  <option key={t.name}>{t.name}</option>
                ))}
              </select>
            </label>
            <p>Existing meals stay in place. Only the additions below will be scheduled.</p>
            {rows.map((r, i) => (
              <div className="template-row" key={i}>
                <b>{dayOf(r.day).toLocaleDateString('en-US', { weekday: 'short' })}</b>
                <span>{r.name ?? 'Missing recipe'}</span>
                <em>{r.reason || (r.occupied ? 'Add alongside' : 'Add')}</em>
              </div>
            ))}
            <button
              className="plan-primary"
              disabled={!additions.length}
              onClick={() => {
                if (change({ type: 'append', meals: additions }, 'Template applied'))
                  modal.current?.close()
              }}
            >
              Add {additions.length} {additions.length === 1 ? 'meal' : 'meals'}
            </button>
            <button
              className="plan-text"
              onClick={() => {
                if (window.confirm('Remove this saved template? Planned meals will stay.'))
                  store(
                    list.filter((t) => t !== chosen),
                    'Template removed.'
                  )
              }}
            >
              Remove template
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </dialog>
    </>
  )
}
