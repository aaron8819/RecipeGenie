'use client'
import { useBook } from '../recipes/book'
import { shoppingDishes } from '../recipes/read'
import Link from 'next/link'
import { QuickAdd, EditExtra } from './entry'
import { nameKey } from './quick-add'
import { Review } from './review'
import { initial, reason, activeTrip } from './rules'
import { Organization } from './organization'
import { useEffect, useState, useRef, type ReactNode } from 'react'
import { Icon } from '../../icon'
import { Photo } from '../../photo'
import { dayOf, resolveWeek, weekOf } from '../../lib/planner-utils'
import { dateOf, slots } from '../planner/plan'
import { usePlan } from '../planner/use-plan'
import { useBasket } from './use-basket'
import {
  aisles,
  buildList,
  emptyTrip,
  listText,
  toggle,
  type Dish,
  type Picked,
  type Row,
  type Trip,
  type Selection,
} from './list'
import './shopping.css'

const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' })
const recipeKey = (day: string, dish: Dish) => day + ':' + dish.id

export function Shopping({
  compact = false,
  week,
  request,
  servings,
}: {
  compact?: boolean
  request: string
  servings: number
  week: string
}) {
  const planner = usePlan()
  const box = useBook()
  if (!box.book) return <p role="alert">{box.error}</p>
  const recipes = shoppingDishes(box.all, box.book.archived)
  if (!planner.plan) return <p role="status">{planner.error || 'Opening shopping list…'}</p>
  const days = resolveWeek(week, planner.today)
  const options: Picked[] = days
    .flatMap((d) => slots(planner.plan, d))
    .map((day) => {
      const entry = planner.plan[day]
      const dish = recipes.find((r) => r.id === entry?.recipe)
      if (!dish) return null
      return {
        dish,
        key: recipeKey(day, dish),
        label:
          weekday.format(dayOf(dateOf(day))) +
          ' · ' +
          dish.name +
          (entry.cooked ? ' · Cooked' : ''),
      }
    })
    .filter((p) => p !== null)
  const suggested = options
    .filter((p) => !planner.plan[p.key.split(':')[0]].cooked)
    .map((p) => p.key)
  return (
    <ShoppingWeek
      compact={compact}
      key={days[0] + request}
      request={request}
      servings={servings}
      days={days}
      options={options}
      recipes={recipes}
      suggested={suggested}
    />
  )
}

function ShoppingWeek({
  compact,
  request,
  servings,
  days,
  options,
  recipes,
  suggested,
}: {
  compact?: boolean
  request: string
  servings: number
  days: string[]
  options: Picked[]
  recipes: Dish[]
  suggested: string[]
}) {
  const state = useBasket()
  const [store, setStore] = useState(false)
  const [draft, setDraft] = useState<string[]>([])
  const [copied, setCopied] = useState('')
  const picker = useRef<HTMLDialogElement>(null)

  const details = useRef<HTMLDialogElement>(null)
  const [active, setActive] = useState('')
  const [edits, setEdits] = useState<Record<string, Selection>>({})
  const [once, setOnce] = useState<string[]>([])
  const [snapshot, setSnapshot] = useState('')
  const [focus, setFocus] = useState('')
  const [folded, fold] = useState<string[]>([])
  const [organize, setOrganize] = useState(false)
  const [clear, setClear] = useState(false)
  const monday = days[0]
  if (!state.basket) return <p role="status">{state.error || 'Opening shopping list…'}</p>
  const { basket, save } = state
  const changed = snapshot !== JSON.stringify([basket, recipes.map((r) => r.revision)])
  const tripKey = activeTrip(basket, monday)
  const order = basket.order ?? aisles
  const savedTrip = basket.weeks[tripKey] ?? emptyTrip()
  const selections = { ...savedTrip.selections }
  const revised: string[] = []
  for (const key of savedTrip.picks) {
    const dish = recipes.find((r) => r.id === key.split(':')[1])
    if (!dish || dish.revision === (selections[key]?.revision ?? '1')) continue
    revised.push(dish.name)
    const old = selections[key]
    selections[key] = {
      ...initial({ dish, key, label: dish.name }),
      count: dish.ingredients.some((i) => 'wording' in i.measure && i.measure.fixed)
        ? dish.yield ?? 1
        : old?.count ?? dish.yield ?? 1,
    }
  }
  const trip: Trip = { ...savedTrip, selections }
  const standalone = recipes
    .filter((d) => !d.archived || trip.picks.includes(recipeKey('box', d)) || d.id === request)
    .map((dish) => ({
      dish,
      label: dish.name,
      key: recipeKey('box', dish),
    }))
  const choices = [...options, ...standalone]
  for (const key of trip.picks) {
    if (choices.some((c) => c.key === key)) continue
    const [day, id] = key.split(':')
    const dish = recipes.find((r) => r.id === id)
    if (dish && /^\d{4}-\d\d-\d\d(?:~\d+)?$/.test(day))
      choices.push({
        key,
        dish,
        label: date.format(dayOf(dateOf(day))) + ' · ' + dish.name,
      })
  }
  function selected(keys: string[]) {
    return choices.filter((c) => keys.includes(c.key))
  }
  const picks = selected(trip.picks)
  const rows = buildList(picks, trip.extras, trip.selections, basket.preferences)
  const why = (r: Row) => (trip.once?.includes(r.id) ? '' : reason(r, basket))
  const skipped = rows.filter((r) => why(r).startsWith('Usually'))
  const inPantry = (r: Row) => why(r) === 'In pantry'
  const pantry = rows.filter(inPantry)
  const buy = rows.filter((r) => !why(r))
  const cart = buy.filter((r) => trip.checked.includes(r.coverage))
  const left = buy.filter((r) => !trip.checked.includes(r.coverage))
  const item = rows.find((r) => r.id === active)
  const missing = trip.picks.length !== picks.length
  function commit(
    next: Trip,
    message: string,
    stock = basket.pantry,
    preferences = basket.preferences
  ) {
    const result = save(
      {
        ...basket,
        active: tripKey,
        preferences,
        pantry: stock,
        weeks: {
          ...basket.weeks,
          [tripKey]:
            next.selections === trip.selections
              ? { ...next, selections: savedTrip.selections }
              : next,
        },
      },
      message
    )
    if (result) setCopied('')
    return result
  }
  function apply() {
    const selections = Object.fromEntries(
      selected(draft).map((p) => [p.key, edits[p.key] ?? initial(p)])
    )
    const updated = buildList(selected(draft), trip.extras, selections)
    if (
      commit(
        {
          ...trip,
          picks: draft,
          selections,
          once: once.filter((id) => updated.some((r) => r.id === id)),
          checked: trip.checked.filter((id) => updated.some((r) => r.coverage === id)),
        },
        'Shopping list updated'
      )
    )
      picker.current?.close()
  }
  function stock(row: Row) {
    const returning = !!why(row)
    const previous = trip.once ?? []
    const exact = basket.pantry.includes(row.id)
    const stock = exact || !returning ? toggle(basket.pantry, row.id) : basket.pantry
    const force = returning && reason(row, { ...basket, pantry: stock })
    const next = {
      ...trip,
      once: [...previous.filter((id) => id !== row.id), ...(force ? [row.id] : [])],
      checked: trip.checked.filter((id) => id !== row.coverage),
    }
    if (commit(next, returning ? 'Returned to shopping list' : 'Moved to pantry', stock))
      details.current?.close()
  }
  function choose(target?: Picked) {
    const keys = target
      ? Array.from(new Set([...trip.picks, target.key]))
      : trip.picks.length
      ? trip.picks
      : suggested
    setSnapshot(JSON.stringify([basket, recipes.map((r) => r.revision)]))
    setFocus(target?.key ?? '')
    setDraft(keys)
    const settings = { ...trip.selections }
    if (
      target &&
      !target.dish.ingredients.some((i) => 'wording' in i.measure && i.measure.fixed) &&
      Number.isInteger(servings) &&
      servings >= 1 &&
      servings <= 100
    )
      settings[target.key] = { ...(settings[target.key] ?? initial(target)), count: servings }
    setEdits(settings)
    setOnce(trip.once ?? [])
    picker.current?.showModal()
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(listText(left, order))
      setCopied('Copied remaining items')
    } catch {
      setCopied('Couldn’t copy. Check clipboard access.')
    }
  }
  function showRow(r: Row) {
    const done = cart.includes(r)
    return (
      <li key={r.id} className="shop-row">
        {!why(r) && (
          <label>
            <input
              type="checkbox"
              aria-label={r.name}
              checked={done}
              onChange={() =>
                commit(
                  { ...trip, checked: toggle(trip.checked, r.coverage) },
                  done ? 'Returned to list' : 'Added to cart'
                )
              }
            />
          </label>
        )}
        <button
          className="shop-item"
          onClick={() => {
            setSnapshot(JSON.stringify([basket, recipes.map((r) => r.revision)]))
            setActive(r.id)
            details.current?.showModal()
          }}
        >
          <span>
            <strong>{r.name}</strong>
            {why(r) && <small>{why(r)}</small>}
            {!store && r.sources.length > 1 && <small>{r.sources.length} uses</small>}
          </span>
          <b>{r.amount}</b>
          <span aria-hidden="true">›</span>
        </button>
      </li>
    )
  }
  function group(title: string, items: Row[], collapsed = false) {
    if (!items.length) return null
    const content = <ul>{items.map(showRow)}</ul>
    return collapsed ? (
      <details key={title} className="shop-group">
        <summary>
          {title} · {items.length}
        </summary>
        {content}
      </details>
    ) : (
      <section className="shop-group" id={'aisle-' + order.indexOf(title)} key={title}>
        <h2>
          <button
            aria-expanded={!folded.includes(title)}
            onClick={() => fold(toggle(folded, title))}
          >
            {title} {folded.includes(title) ? '＋' : '−'}
          </button>
          <span>{items.length}</span>
        </h2>
        {!folded.includes(title) && content}
      </section>
    )
  }
  function option(p: Picked) {
    return (
      <Review
        key={p.key}
        pick={p}
        selected={draft.includes(p.key)}
        selection={edits[p.key] ?? initial(p)}
        basket={basket}
        once={once}
        expand={focus === p.key}
        choose={() => setDraft(toggle(draft, p.key))}
        change={(s) => setEdits({ ...edits, [p.key]: s })}
        override={setOnce}
      />
    )
  }
  const quick = (
    <QuickAdd
      existing={buy.map((row) => row.name)}
      preferences={basket.preferences}
      add={(items, message) => commit({ ...trip, extras: [...trip.extras, ...items] }, message)}
    />
  )
  if (compact)
    return (
      <section className="shopping daily-cart">
        <div className="plan-line">
          <h2>Shopping</h2>
          <Link href="/shopping">View list →</Link>
        </div>
        <p>
          {left.length} to buy · {cart.length} in cart
        </p>
        {quick}
        <ul>
          {left.slice(0, 5).map((r) => (
            <li key={r.id}>
              <label>
                <input
                  type="checkbox"
                  checked={false}
                  onChange={() =>
                    commit({ ...trip, checked: toggle(trip.checked, r.coverage) }, 'Added to cart')
                  }
                />
                <span>{r.name}</span>
                <b>{r.amount}</b>
              </label>
            </li>
          ))}
        </ul>
        {left.length > 5 && <Link href="/shopping">See {left.length - 5} more →</Link>}
        {(state.error || state.message) && (
          <div className="daily-feedback" role="status">
            {state.error || state.message}{' '}
            {state.message && <button onClick={state.undo}>Undo</button>}
          </div>
        )}
      </section>
    )
  const direct =
    options.find((p) => p.key === request) ??
    picks.find((p) => p.dish.id === request) ??
    standalone.find((p) => p.dish.id === request)
  const adjacent = (n: number) => '/shopping?week=' + weekOf(dayOf(monday), n)[0]
  const period =
    date.format(dayOf(monday)) + ' – ' + date.format(dayOf(days[6])) + ', ' + days[6].slice(0, 4)
  return (
    <div className={'shopping' + (store ? ' shopping-store' : '')}>
      <div className="shop-head">
        <h1>{store ? 'Store mode' : 'Shopping list'}</h1>
        <button
          className="shop-primary"
          onClick={() => {
            setStore(!store)
            window.scrollTo(0, 0)
          }}
        >
          <Icon name="list" />
          {store ? 'Exit store mode' : 'Store mode'}
        </button>
      </div>
      <div className="shop-grid">
        {!store && (
          <div className="shop-tools">
            <section className="shop-plan">
              <div className="shop-period">
                <Link aria-label="Previous week" href={adjacent(-1)}>
                  ‹
                </Link>
                <b>{period}</b>
                <Link aria-label="Next week" href={adjacent(1)}>
                  ›
                </Link>
              </div>
              {picks.length ? (
                <>
                  <div className="shop-photos">
                    {picks.slice(0, 5).map((p) => (
                      <Photo key={p.key} index={p.dish.photo} />
                    ))}
                  </div>
                  <h2>
                    {picks.length} {picks.length === 1 ? 'meal' : 'meals'} on your list
                  </h2>
                </>
              ) : (
                <>
                  <h2>Shop your week</h2>
                  <p>
                    {options.length
                      ? options.length +
                        ' planned dinners available. Choose which ones to shop for.'
                      : 'Choose recipes or add a few things by hand.'}
                  </p>
                </>
              )}
              {missing && <p role="alert">Some recipes are unavailable. Review your selection.</p>}
              <button className="shop-primary" onClick={() => choose()}>
                {trip.picks.length
                  ? 'Review meals'
                  : options.length
                  ? 'Choose dinners'
                  : 'Choose recipes'}
              </button>
              <Link className="shop-link" href={'/planner?week=' + monday}>
                View meal plan <Icon name="arrow" size={16} />
              </Link>
            </section>
            <p className="shop-note">
              One trip across weeks. Changing the week only changes meal suggestions.
            </p>
            <div className="trip-tools">
              <Link href="/pantry">Manage pantry →</Link>
              <button
                onClick={() => {
                  setSnapshot(JSON.stringify([basket, recipes.map((r) => r.revision)]))
                  setOrganize(true)
                }}
              >
                Arrange aisles
              </button>
              {Object.keys(basket.weeks).length > 1 && (
                <label>
                  Saved list{' '}
                  <select
                    value={tripKey}
                    onChange={(e) => save({ ...basket, active: e.target.value }, 'List opened')}
                  >
                    {Object.keys(basket.weeks).map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
              )}
              {rows.length > 0 && (
                <button
                  onClick={() => {
                    setSnapshot(JSON.stringify([basket, recipes.map((r) => r.revision)]))
                    setClear(true)
                  }}
                >
                  Finish trip
                </button>
              )}
            </div>
          </div>
        )}
        <div className="shop-list">
          <div className="shop-progress">
            <div>
              <strong>{left.length} to buy</strong>
              <span>
                {cart.length} in cart · {pantry.length} in pantry
              </span>
            </div>
            <progress aria-label="Shopping progress" max={buy.length || 1} value={cart.length} />
            {store && left.length > 0 && (
              <select
                aria-label="Jump to aisle"
                value=""
                onChange={(e) => {
                  const i = Number(e.target.value)
                  fold(folded.filter((a) => a !== order[i]))
                  document.getElementById('aisle-' + i)?.scrollIntoView()
                }}
              >
                <option disabled value="">
                  Jump to aisle
                </option>
                {order.map(
                  (a, i) =>
                    left.some((r) => r.aisle === a) && (
                      <option key={a} value={i}>
                        {a}
                      </option>
                    )
                )}
              </select>
            )}
          </div>
          {revised.length > 0 && (
            <p className="edit-info" role="status">
              Updated ingredients for {revised.join(', ')}. Review meals to confirm fresh ingredient
              choices.
            </p>
          )}
          {quick}{' '}
          <div className="shop-actions">
            <button disabled={!left.length} onClick={copy}>
              Copy remaining
            </button>
          </div>
          {copied && <p role="status">{copied}</p>}
          {!left.length && (
            <div className="shop-empty">
              <Icon name={rows.length ? 'spark' : 'list'} size={34} />
              <h2>{rows.length ? 'All set for this trip' : 'Your list is empty'}</h2>
              <p>
                {rows.length
                  ? 'Everything is in your cart or set aside.'
                  : 'Type groceries above or choose meals for the week.'}
              </p>
            </div>
          )}
          {order.map((a) =>
            group(
              a,
              left.filter((r) => r.aisle === a)
            )
          )}
          {group('In cart', cart, true)}
          {group('In pantry', pantry, true)}
          {group('Usually skip', skipped, true)}
        </div>
      </div>
      {(state.error || state.message) && (
        <div role="status" className="shop-notice">
          {state.error || state.message}
          {state.message && <button onClick={state.undo}>Undo</button>}
          <button aria-label="Dismiss" onClick={state.dismiss}>
            ×
          </button>
        </div>
      )}
      {direct && <AutoReview open={() => choose(direct)} />}
      {(organize || clear) && changed && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal()
          }}
          onCancel={() => {
            setClear(false)
            setOrganize(false)
          }}
        >
          <Heading
            close={() => {
              setClear(false)
              setOrganize(false)
            }}
          >
            List changed
          </Heading>
          <p>Reopen to review the latest changes.</p>
        </dialog>
      )}
      {organize && !changed && (
        <Organization
          order={order}
          close={() => setOrganize(false)}
          apply={(order) => {
            if (save({ ...basket, order }, 'Aisles updated')) setOrganize(false)
          }}
        />
      )}
      {clear && !changed && (
        <Confirm
          close={() => setClear(false)}
          apply={() => {
            if (commit(emptyTrip(), 'Trip cleared')) setClear(false)
          }}
        />
      )}
      <dialog ref={picker} aria-label="Choose meals">
        <Heading close={() => picker.current?.close()}>Choose meals</Heading>
        <p>
          Tap the serving count to adjust portions or choose ingredients. Pantry and skipped items
          stay off the list unless you include them.
        </p>
        {choices.filter((p) => p.key === focus).map(option)}
        {options.length > 0 && <h3>Week of {date.format(dayOf(monday))}</h3>}
        {options.filter((p) => p.key !== focus).map(option)}
        {choices.length > options.length + standalone.length && (
          <>
            <h3>Other saved meals</h3>
            {choices
              .slice(options.length + standalone.length)
              .filter((p) => p.key !== focus)
              .map(option)}
          </>
        )}
        <h3>Extra recipes</h3>
        {standalone.filter((p) => p.key !== focus).map(option)}
        <div className="shop-save">
          {snapshot !== JSON.stringify([basket, recipes.map((r) => r.revision)]) && (
            <p role="alert">List changed. Close and reopen to review.</p>
          )}
          {state.error && <p role="alert">{state.error}</p>}
          <button
            disabled={snapshot !== JSON.stringify([basket, recipes.map((r) => r.revision)])}
            className="shop-primary"
            onClick={apply}
          >
            Update list · {draft.length} selected
          </button>
        </div>
      </dialog>
      <dialog ref={details} aria-label="Item details">
        <Heading close={() => details.current?.close()}>{item?.name ?? 'Item changed'}</Heading>
        {changed && <p role="alert">List changed. Close and reopen this item.</p>}
        {item && !changed && (
          <>
            <p>
              {item.amount} · {item.aisle}
            </p>
            {item.manual ? (
              <>
                <EditExtra
                  key={item.id + snapshot}
                  order={order}
                  item={{ id: item.id, name: item.name, amount: item.amount, aisle: item.aisle }}
                  others={buy.filter((r) => r.id !== item.id).map((r) => r.name)}
                  onSave={(next) => {
                    const preferences =
                      next.aisle === item.aisle
                        ? basket.preferences
                        : { ...basket.preferences, [nameKey(next.name)]: next.aisle }
                    const checked =
                      next.name === item.name && next.amount === item.amount
                        ? trip.checked
                        : trip.checked.filter((id) => id !== item.id)
                    if (
                      commit(
                        {
                          ...trip,
                          checked,
                          extras: trip.extras.map((e) => (e.id === item.id ? next : e)),
                        },
                        'Item updated',
                        basket.pantry,
                        preferences
                      )
                    )
                      details.current?.close()
                  }}
                />
                <button
                  className="shop-remove"
                  onClick={() => {
                    if (
                      commit(
                        {
                          ...trip,
                          extras: trip.extras.filter((e) => e.id !== item.id),
                          checked: trip.checked.filter((id) => id !== item.coverage),
                        },
                        'Item removed'
                      )
                    )
                      details.current?.close()
                  }}
                >
                  Remove item
                </button>
              </>
            ) : (
              <>
                <label className="stock-row">
                  Aisle
                  <select
                    value={item.aisle}
                    onChange={(e) =>
                      commit(trip, 'Aisle updated', basket.pantry, {
                        ...basket.preferences,
                        [nameKey(item.name)]: e.target.value,
                      }) && details.current?.close()
                    }
                  >
                    {order.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
                <h3>Where it’s used</h3>
                {item.sources.map((s, i) => (
                  <div className="shop-source" key={i}>
                    <span>{s.label}</span>
                    <b>{s.amount}</b>
                  </div>
                ))}
                <p>{why(item) || 'Have enough? Move this purchase to your pantry.'}</p>
                <button className="shop-primary" onClick={() => stock(item)}>
                  {why(item) ? 'Return to shopping list' : 'I have this in my pantry'}
                </button>
              </>
            )}
            {state.error && <p role="alert">{state.error}</p>}
          </>
        )}
      </dialog>
    </div>
  )
}
function Heading({ children, close }: { children: ReactNode; close: () => void }) {
  return (
    <div className="shop-title">
      <h2>{children}</h2>
      <button aria-label="Close" onClick={close}>
        ×
      </button>
    </div>
  )
}
function AutoReview({ open }: { open: () => void }) {
  const started = useRef(false)
  useEffect(() => {
    if (!started.current) {
      started.current = true
      open()
      window.history.replaceState(null, '', '/shopping')
    }
  }, [open])
  return null
}
function Confirm({ close, apply }: { close: () => void; apply: () => void }) {
  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal()
      }}
      onCancel={close}
    >
      <Heading close={close}>Finish this trip?</Heading>
      <p>
        Clear meals, groceries and cart. Your pantry, aisle preferences and meal plan stay as they
        are.
      </p>
      <button className="shop-primary" onClick={apply}>
        Clear list
      </button>
    </dialog>
  )
}
