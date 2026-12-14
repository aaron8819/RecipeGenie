'use client'
import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { dayOf, dateKey } from '../../lib/planner-utils'
import { midnight } from '../journal/calendar'
import { Journal } from '../journal/journal'
import { saveWeek } from './save'
import { additions, type Change, type Meal } from './schedule'
import './planner.css'
import './account.css'
type Props = {
  readOnly: boolean
  owner: string
  today: string
  days: string[]
  initial?: string
  recipes: { id: string; name: string }[]
  plan: { entries: Meal[]; version: string; scale: number }
  templates: { name: string; id: string; entries: Meal[] }[]
}
const short = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const label = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
export function AccountPlanner({
  readOnly,
  owner,
  days,
  today,
  initial,
  recipes,
  plan,
  templates,
}: Props) {
  const router = useRouter()
  const [busy, start] = useTransition()
  const [error, warn] = useState('')
  const [notice, setNotice] = useState('')
  const [name, rename] = useState('')
  const [selected, pick] = useState('')
  const [recipe, choose] = useState(initial ?? '')
  const [day, schedule] = useState(days.indexOf(today))
  const titles = new Map(recipes.map((r) => [r.id, r.name]))
  const available = recipes.filter((r) => !plan.entries.some((m) => m.id === r.id))
  const template = templates.find((t) => t.id === selected)
  const extra = template ? additions(plan.entries, template.entries, new Set(titles.keys())) : []
  function run(change: Change, message: string) {
    warn('')
    setNotice('')
    start(async () => {
      try {
        const problem = await saveWeek(owner, days[0], plan.version, change)
        if (problem) {
          warn(problem)
          return
        }
        if (change.kind === 'add') choose('')
        if (change.kind === 'save') rename('')
        if (change.kind === 'apply') pick('')
        setNotice(message)
        router.refresh()
      } catch {
        warn('Connection lost. Refresh to check your week.')
      }
    })
  }
  const options = (
    <>
      <option value={-1}>Unscheduled</option>
      {days.map((d, i) => (
        <option key={d} value={i}>
          {label.format(dayOf(d))}
        </option>
      ))}
    </>
  )
  const week = (n: number) => '/recipes/planner?week=' + dateKey(midnight(dayOf(days[0]), n * 7))
  function meal(m: Meal) {
    const title = titles.get(m.id)
    return (
      <div key={m.id} className="ap-meal">
        {title ? (
          <Link href={'/recipes/' + m.id}>{title}</Link>
        ) : (
          <strong>Recipe unavailable</strong>
        )}
        {readOnly ? (
          m.cooked && <span>✓ Cooked</span>
        ) : m.cooked ? (
          <>
            <span>✓ Cooked</span>
            {m.eventId && (
              <button
                disabled={busy}
                onClick={() =>
                  run(
                    { kind: 'undo', id: m.id },
                    'Cook undone. Other Journal entries are unchanged.'
                  )
                }
              >
                Undo cook
              </button>
            )}
          </>
        ) : (
          <>
            {title && (
              <select
                aria-label={'Move ' + title}
                value={m.day ?? -1}
                onChange={(e) =>
                  run(
                    {
                      kind: 'move',
                      id: m.id,
                      day: e.target.value === '-1' ? null : Number(e.target.value),
                    },
                    'Meal moved'
                  )
                }
              >
                {options}
              </select>
            )}
            {title && m.day !== null && days[m.day] <= today && (
              <button onClick={() => run({ kind: 'cook', id: m.id }, 'Added to Kitchen Journal')}>
                Mark cooked
              </button>
            )}
            <button
              onClick={() => {
                if (confirm('Remove this meal from this week?'))
                  run({ kind: 'remove', id: m.id }, 'Meal removed')
              }}
            >
              Remove
            </button>
          </>
        )}
      </div>
    )
  }
  return (
    <section
      className={initial && available.some((r) => r.id === initial) ? 'ap ap-incoming' : 'ap'}
    >
      <div className="plan-line plan-head">
        <h1>Meal planner</h1>
        <Journal key={plan.version} owner={owner} />
      </div>
      <div className="plan-line ap-summary">
        {!readOnly && (
          <a className="ap-shortcut" href="#ap-pick">
            ＋ Add meal
          </a>
        )}
        <a className="ap-shortcut" href="#ap-templates">
          Templates
        </a>
        <Link href={'/recipes/shopping?week=' + days[0]}>
          {readOnly ? 'View shopping list →' : 'Shop this week →'}
        </Link>
        <span>
          {plan.entries.filter((m) => m.cooked).length} of {plan.entries.length} cooked
          {plan.scale !== 1 ? ' · ' + plan.scale + '×' : ''}
        </span>
      </div>
      <p role="status">{busy ? 'Saving…' : notice}</p>
      {error && (
        <p role="alert">
          {error}{' '}
          <button
            onClick={() => {
              warn('')
              router.refresh()
            }}
          >
            Refresh week
          </button>
        </p>
      )}
      <fieldset disabled={busy} className="plan-layout" aria-busy={busy}>
        <div className="plan-calendar">
          <div className="plan-line plan-dates">
            <Link aria-label="Previous week" href={week(-1)}>
              ›
            </Link>
            <h2>
              {short.format(dayOf(days[0]))} – {short.format(dayOf(days[6]))}, {days[6].slice(0, 4)}
            </h2>
            <Link aria-label="Next week" href={week(1)}>
              ›
            </Link>
          </div>
          {!days.includes(today) && (
            <Link className="ap-return" href="/recipes/planner">
              This week
            </Link>
          )}
          {[...days, null].map((d, i) => {
            const entries = plan.entries.filter((m) => m.day === (d ? i : null))
            return (
              <section
                className="ap-day"
                key={d ?? 'later'}
                aria-current={d === today ? 'date' : undefined}
              >
                <b>
                  {d === today ? 'Today · ' : ''}
                  {d ? label.format(dayOf(d)) : 'Unscheduled'}
                </b>
                {entries.map(meal)}
                {!entries.length &&
                  (readOnly ? (
                    <p>No meals planned</p>
                  ) : (
                    <button
                      onClick={() => {
                        schedule(d ? i : -1)
                        document.getElementById('ap-pick')?.focus()
                      }}
                    >
                      ＋ Add meal
                    </button>
                  ))}
              </section>
            )
          })}
        </div>
        {readOnly ? (
          <aside id="ap-templates" className="ap-saved">
            <h2>Saved weeks</h2>
            {!templates.length && <p>No saved templates.</p>}
            {templates.map((t) => (
              <details key={t.id}>
                <summary>{t.name}</summary>
                <ul>
                  {t.entries.map((m) => (
                    <li key={m.id}>
                      {m.day === null
                        ? 'Unscheduled'
                        : new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(
                            dayOf(days[m.day])
                          )}{' '}
                      · {titles.get(m.id) ?? 'Recipe unavailable'}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </aside>
        ) : (
          <aside>
            <div className="plan-fill">
              <h2>Add a meal</h2>
              <select
                id="ap-pick"
                aria-label="Choose recipe"
                value={available.some((r) => r.id === recipe) ? recipe : ''}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">Choose recipe</option>
                {available.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Schedule for"
                value={day}
                onChange={(e) => schedule(Number(e.target.value))}
              >
                {options}
              </select>
              <button
                className="ap-primary"
                disabled={!available.some((r) => r.id === recipe)}
                onClick={() =>
                  run({ kind: 'add', id: recipe, day: day < 0 ? null : day }, 'Meal added')
                }
              >
                Add to week
              </button>
              <p>Each recipe can appear once per week. Multiple meals can share a day.</p>
            </div>
            <div className="plan-fill">
              <h2>Week templates</h2>
              <select
                id="ap-templates"
                aria-label="Saved weeks"
                value={selected}
                onChange={(e) => pick(e.target.value)}
              >
                <option value="">Choose a template</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              {template && (
                <>
                  <p>
                    {extra.length} new · {template.entries.length - extra.length} already planned or
                    unavailable
                  </p>
                  {extra.map((m) => (
                    <p key={m.id}>
                      {m.day === null ? 'Unscheduled' : label.format(dayOf(days[m.day]))} ·{' '}
                      {titles.get(m.id)}
                    </p>
                  ))}
                  <button
                    className="ap-primary"
                    disabled={!extra.length}
                    onClick={() => run({ kind: 'apply', id: template.id }, 'Template applied')}
                  >
                    Add meals
                  </button>
                </>
              )}
              <input
                type="text"
                aria-label="Template name"
                value={name}
                placeholder="Name this week"
                maxLength={80}
                onChange={(e) => rename(e.target.value)}
              />
              <button
                disabled={!name.trim() || !plan.entries.length}
                onClick={() => run({ kind: 'save', name }, 'Template saved')}
              >
                Save template
              </button>
            </div>
          </aside>
        )}
      </fieldset>
    </section>
  )
}
