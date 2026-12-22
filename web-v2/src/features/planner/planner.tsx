'use client'
import { slots, dateOf, nextSlot } from './plan'
import { Templates } from './templates'
import { candidates } from './weeks'
import { Shopping } from '../shopping/shopping'
import { useBook } from '../recipes/book'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { Icon } from '../../icon'
import { Photo } from '../../photo'
import { dayOf, weekOf, resolveWeek } from '../../lib/planner-utils'
import type { Summary } from '../recipes/model'
import { Journal } from '../journal/journal'
import { usePlan } from './use-plan'
import './planner.css'
const dayLabel = new Intl.DateTimeFormat('en-US', { weekday: 'short' })
const short = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const long = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
function range(week: string[]) {
  const start = dayOf(week[0]),
    end = dayOf(week[6])
  return (
    short.format(start) +
    (start.getFullYear() === end.getFullYear() ? '' : ', ' + start.getFullYear()) +
    ' – ' +
    (start.getMonth() === end.getMonth() ? end.getDate() : short.format(end)) +
    ', ' +
    end.getFullYear()
  )
}
function minutes(r: Summary) {
  return r.minutes ? r.minutes + ' min · ' + r.category : r.category
}

function shuffledIds(unused: Summary[]) {
  const choices = unused.map((r) => r.id)
  for (let i = choices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[choices[i], choices[j]] = [choices[j], choices[i]]
  }
  return choices
}
export function Planner({ week, daily = false }: { week: string; daily?: boolean }) {
  const box = useBook()
  const state = usePlan()
  const [editing, edit] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('All recipes')
  const [avoid, setAvoid] = useState(daily ? 7 : 0)
  const [skip, setSkip] = useState<number[]>([])
  const [category, setCategory] = useState('')
  const [limit, setLimit] = useState(7)
  const [original, setOriginal] = useState('')
  const modal = useRef<HTMLDialogElement>(null)
  if (!box.book) return <p role="alert">{box.error}</p>
  const recipes = box.ranked
  if (!state.plan) return <p role="status">{state.error || 'Opening your week…'}</p>
  const { today, plan, change } = state
  const days = resolveWeek(week, today)
  const current = days.includes(today)
  const planned = days.flatMap((day) => slots(plan, day))
  const count = planned.length
  const cooked = planned.filter((day) => plan[day].cooked).length
  const open = days.filter((day) => day >= today && !slots(plan, day).length)
  const eligible = open.filter((d) => !skip.includes(days.indexOf(d)))
  const matches = recipes
    .filter((r) => !box.book.archived.includes(r.id))
    .filter((r) =>
      filter === 'Quick'
        ? r.minutes !== null && r.minutes <= 30
        : filter === 'Favorites'
        ? r.favorite
        : filter === 'Vegetarian'
        ? r.tags.includes('Vegetarian')
        : true
    )
  const unused = candidates(matches, plan, days, today, avoid, category)
  const available = recipes.filter((r) => !box.book.archived.includes(r.id))
  const focusDay = current ? today : days[0]
  const scheduled = slots(plan, focusDay).map((k) => plan[k])
  const first = scheduled.find((m) => !m.cooked) ?? scheduled[0]
  const featured = first ? recipes.find((r) => r.id === first.recipe) : unused[0]
  const link = (id: string) =>
    '/recipes/' + id + (daily ? '?from=today' : '?from=planner&week=' + days[0])
  const show = (day: string) => {
    setOriginal(JSON.stringify(plan))
    edit(day)
    setSearch('')
    modal.current?.showModal()
  }
  function fill() {
    const choices = shuffledIds(unused).slice(0, limit)
    const added = Math.min(choices.length, eligible.length)
    change(
      { type: 'fill', days, choices, skip: days.filter((_, i) => skip.includes(i)) },
      added + (added === 1 ? ' dinner added' : ' dinners added')
    )
  }
  const stale = original !== JSON.stringify(plan)
  const title = range(days)
  const results = recipes.filter(
    (r) =>
      !box.book.archived.includes(r.id) &&
      r.id !== plan[editing]?.recipe &&
      [r.name, r.category, ...r.tags].join(' ').toLowerCase().includes(search.trim().toLowerCase())
  )
  return (
    <div className={daily ? 'planner daily' : 'planner'}>
      <div className="plan-line plan-head">
        <h1>{daily ? 'Today' : 'Meal planner'}</h1>
        <Journal owner="sample" />
      </div>
      {daily && (
        <div className="today-banner">
          <div>
            <small>{long.format(dayOf(today))}</small>
            <h2>
              {first
                ? featured?.name ?? 'Your meals'
                : featured
                ? 'Try ' + featured.name + ' tonight'
                : 'What’s cooking?'}
            </h2>
            <p>
              {count
                ? cooked +
                  ' of ' +
                  count +
                  ' ' +
                  (count === 1 ? 'meal' : 'meals') +
                  ' cooked this week'
                : 'No meals planned this week'}{' '}
              · {open.length} open {open.length === 1 ? 'date' : 'dates'}
            </p>
            {featured && (
              <Link href={link(featured.id)}>{first ? 'Open recipe' : 'View suggestion'} →</Link>
            )}
            {!first && featured && (
              <button
                onClick={() =>
                  change(
                    { type: 'append', meals: [{ day: today, recipe: featured.id }] },
                    'Meal added'
                  )
                }
              >
                ＋ Add to today
              </button>
            )}
          </div>
          {featured && <Photo index={featured.photo} />}
        </div>
      )}
      <div className="plan-layout">
        <div className="plan-calendar">
          {daily ? (
            <div className="plan-line daily-title">
              <h2>Today’s meals</h2>
              <Link href="/planner">View week →</Link>
            </div>
          ) : (
            <div className="plan-line plan-dates">
              <Link
                aria-label="Previous week"
                href={'/planner?week=' + weekOf(dayOf(days[0]), -1)[0]}
              >
                <Icon name="arrow" />
              </Link>
              <h2>{title}</h2>
              <Link aria-label="Next week" href={'/planner?week=' + weekOf(dayOf(days[0]), 1)[0]}>
                <Icon name="arrow" />
              </Link>
              {!current && (
                <Link className="plan-text" href="/planner">
                  This week
                </Link>
              )}
            </div>
          )}
          <ol>
            {(daily ? [today] : days).flatMap((dateKey) => {
              const keys = slots(plan, dateKey)
              return (keys.length ? keys : [dateKey]).map((day, n) => {
                const date = dayOf(dateKey),
                  entry = plan[day],
                  recipe = recipes.find((r) => r.id === entry?.recipe)
                return (
                  <li
                    key={day}
                    className={'plan-row' + (!entry && dateKey < today ? ' past-empty' : '')}
                    aria-current={dateKey === today ? 'date' : undefined}
                    aria-label={long.format(date)}
                  >
                    <time dateTime={dateKey}>
                      {n === 0 && (
                        <>
                          <small>{dateKey === today ? 'Today' : dayLabel.format(date)}</small>
                          <b>{date.getDate()}</b>
                        </>
                      )}
                      {n === keys.length - 1 && (
                        <button
                          className="plan-plus"
                          aria-label={'Add another meal on ' + long.format(date)}
                          onClick={() => show(nextSlot(plan, dateKey))}
                        >
                          ＋
                        </button>
                      )}
                    </time>
                    {recipe ? (
                      <>
                        <Link className="plan-recipe" href={link(recipe.id)}>
                          <Photo index={recipe.photo} />
                          <div>
                            <strong>{recipe.name}</strong>
                            <span>{minutes(recipe)}</span>
                          </div>
                        </Link>
                        <div className="plan-actions">
                          {dateKey <= today && (
                            <button
                              aria-pressed={entry.cooked}
                              onClick={() =>
                                change(
                                  { type: 'cook', day },
                                  entry.cooked ? 'Removed from Journal' : 'Added to Kitchen Journal'
                                )
                              }
                            >
                              {entry.cooked ? '✓ Cooked' : 'Mark cooked'}
                            </button>
                          )}
                          {!entry.cooked && (
                            <button aria-label={'Edit ' + recipe.name} onClick={() => show(day)}>
                              Edit
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <button className="plan-empty" onClick={() => show(day)}>
                        {dateKey < today && !entry
                          ? '＋ Add past dinner'
                          : entry
                          ? 'Replace missing recipe'
                          : '＋ Add dinner'}
                      </button>
                    )}
                  </li>
                )
              })
            })}
          </ol>
        </div>
        {daily ? (
          <Shopping compact week={today} request="" servings={0} />
        ) : (
          <div className="plan-rail">
            <section className="plan-fill">
              <small>
                <Icon name="spark" />
                Plan your week
              </small>
              <h2>
                {count} {count === 1 ? 'meal' : 'meals'} planned
              </h2>
              <div className="plan-progress" aria-hidden="true">
                {days.map((day) => (
                  <i
                    key={day}
                    className={
                      !slots(plan, day).length
                        ? ''
                        : slots(plan, day).every((k) => plan[k].cooked)
                        ? 'done'
                        : 'booked'
                    }
                  />
                ))}
              </div>
              <p data-count={count + ' planned · '}>
                {cooked} cooked · {open.length} {open.length === 1 ? 'open date' : 'open dates'}{' '}
                {current ? 'left' : ''}
              </p>
              {open.length > 0 && (
                <>
                  <select
                    aria-label="Meal preference"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    {['All recipes', 'Quick', 'Vegetarian', 'Favorites'].map((option) => (
                      <option key={option} value={option}>
                        {option === 'Quick' ? '30 minutes or less' : option}
                      </option>
                    ))}
                  </select>
                  <details className="plan-options">
                    <summary>
                      Fine-tune suggestions
                      {skip.length || limit !== 7 || category || avoid
                        ? ' · ' + Math.min(limit, eligible.length, unused.length) + ' matches'
                        : ''}
                    </summary>
                    <label>
                      Category
                      <select value={category} onChange={(e) => setCategory(e.target.value)}>
                        <option value="">Any category</option>
                        {[...new Set(available.map((r) => r.category))].sort().map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Skip recently cooked
                      <select value={avoid} onChange={(e) => setAvoid(+e.target.value)}>
                        {[0, 7, 14, 30].map((n) => (
                          <option key={n} value={n}>
                            {n ? 'Last ' + n + ' days' : 'No time limit'}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Maximum meals
                      <select value={limit} onChange={(e) => setLimit(+e.target.value)}>
                        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                    <fieldset>
                      <legend>Days to fill</legend>
                      <div className="plan-days">
                        {days.map((d, i) => (
                          <button
                            key={d}
                            aria-label={long.format(dayOf(d))}
                            aria-pressed={open.includes(d) && !skip.includes(i)}
                            disabled={!open.includes(d)}
                            onClick={() =>
                              setSkip(skip.includes(i) ? skip.filter((n) => n !== i) : [...skip, i])
                            }
                          >
                            {dayLabel.format(dayOf(d)).slice(0, 2)}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  </details>
                  <button
                    className="plan-primary"
                    onClick={fill}
                    disabled={!unused.length || !eligible.length}
                  >
                    <Icon name="spark" />
                    Fill open days
                  </button>
                  {unused.length < Math.min(eligible.length, limit) && (
                    <p>{unused.length} unused matches. Existing dinners stay in place.</p>
                  )}
                </>
              )}
              <Templates
                {...{ days, plan, today, change, title }}
                recipes={available}
                error={state.error}
              />
            </section>
            {featured && (
              <section className="plan-pick">
                <Link href={link(featured.id)}>
                  <Photo index={featured.photo} />
                  <div>
                    <small>
                      {first
                        ? current
                          ? 'Tonight’s dinner'
                          : 'Monday’s dinner'
                        : 'From your recipe box'}
                    </small>
                    <h2>{featured.name}</h2>
                    <span>{minutes(featured)}</span>
                  </div>
                </Link>
                {!first && focusDay >= today && (
                  <button
                    className="plan-text"
                    onClick={() =>
                      change({ type: 'put', day: focusDay, recipe: featured.id }, 'Dinner added')
                    }
                  >
                    ＋ Add for {current ? 'tonight' : 'Monday'}
                  </button>
                )}
              </section>
            )}
            <Link className="plan-shop" href={'/shopping?week=' + days[0]}>
              <Icon name="list" />
              Shop this week
              <Icon name="arrow" />
            </Link>
            <p className="plan-hint">Sample plans are saved in this browser.</p>
          </div>
        )}
      </div>
      {(state.error || state.message) && (
        <div className="plan-notice" role="status">
          {state.error || state.message}
          {state.message && <button onClick={state.undo}>Undo</button>}
          <button aria-label="Dismiss message" onClick={state.dismiss}>
            ×
          </button>
        </div>
      )}
      <dialog ref={modal} className="plan-dialog" aria-labelledby="choose-day">
        <div className="plan-line">
          <h2 id="choose-day">{editing && long.format(dayOf(dateOf(editing)))}</h2>
          <button aria-label="Close" className="plan-close" onClick={() => modal.current?.close()}>
            ×
          </button>
        </div>
        {state.error && <p role="alert">{state.error}</p>}
        {stale ? (
          <p role="alert">Plan changed. Close and reopen this meal.</p>
        ) : (
          <>
            {' '}
            {plan[editing] && (
              <div className="plan-manage">
                <select
                  aria-label="Move or swap dinner"
                  value=""
                  onChange={(e) => {
                    const to = e.target.value
                    if (
                      to &&
                      change(
                        { type: 'move', day: editing, to },
                        plan[to] ? 'Dinners swapped' : 'Dinner moved'
                      )
                    )
                      modal.current?.close()
                  }}
                >
                  <option value="">Move or swap…</option>
                  {days
                    .filter((d) => d !== dateOf(editing))
                    .flatMap((d) => [
                      ...slots(plan, d).filter((k) => !plan[k].cooked),
                      nextSlot(plan, d),
                    ])
                    .map((d) => (
                      <option key={d} value={d}>
                        {plan[d] ? 'Swap with ' : 'Move to '}
                        {long.format(dayOf(dateOf(d)))}
                        {plan[d]
                          ? ' · ' +
                            (recipes.find((r) => r.id === plan[d].recipe)?.name ?? 'Unavailable')
                          : ''}
                      </option>
                    ))}
                </select>
                <button
                  className="plan-text"
                  onClick={() => {
                    if (change({ type: 'put', day: editing, recipe: null }, 'Dinner removed'))
                      modal.current?.close()
                  }}
                >
                  Remove
                </button>
              </div>
            )}
            {plan[editing] && (
              <Link
                className="plan-text"
                href={
                  '/shopping?week=' +
                  days[0] +
                  '&recipe=' +
                  encodeURIComponent(editing + ':' + plan[editing].recipe)
                }
              >
                Shop this meal →
              </Link>
            )}
            <label>
              {plan[editing] ? 'Choose a replacement' : 'Choose a dinner'}
              <input
                type="search"
                placeholder="Search by recipe, category or tag"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {!results.length && <p>No matching recipes. Try a different search.</p>}
            {results.map((r) => (
              <button
                key={r.id}
                className="plan-recipe"
                onClick={() => {
                  if (
                    change(
                      { type: 'put', day: editing, recipe: r.id },
                      plan[editing] ? 'Dinner replaced' : 'Dinner added'
                    )
                  )
                    modal.current?.close()
                }}
              >
                <Photo index={r.photo} />
                <div>
                  <strong>{r.name}</strong>
                  <span>{minutes(r)}</span>
                </div>
              </button>
            ))}
          </>
        )}
      </dialog>
    </div>
  )
}
