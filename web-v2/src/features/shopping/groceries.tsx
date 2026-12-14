'use client'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { MealReview, type Meal, type Source } from './meal-review'
import { aisleFor, aisles } from './quick-add'
import { saveGroceries, type Action } from './command'
import './groceries.css'
type Stock = { id: string; item: string }
type List = {
  sources: Source[]
  finished: boolean
  revision: number
  items: (Stock & { amount: string; checked: boolean })[]
  pantry: Stock[]
  covered: string[]
}
export function Groceries({
  owner,
  week,
  list,
  meals,
  review,
  cooked,
  scale,
}: {
  owner: string
  week: string
  list: List
  meals: Meal[]
  review: boolean
  cooked: string[]
  scale: number
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [store, setStore] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const resume = useRef(false)
  useEffect(() => {
    if (!pending && resume.current) {
      resume.current = false
      input.current?.focus({ preventScroll: true })
    }
  }, [pending])
  const [stock, showStock] = useState(false)
  const [text, edit] = useState({ add: '', stock: '' })
  const [message, tell] = useState('')
  const [error, warn] = useState(false)
  const [confirmRevision, confirmTrip] = useState<number | null>(null)
  const mode = stock ? 'stock' : 'add'
  const remaining = list.items.filter((i) => !i.checked)
  const cart = list.items.filter((i) => i.checked)
  function run(action: Action, notice: string) {
    resume.current = 'text' in action && document.activeElement === input.current
    confirmTrip(null)
    warn(false)
    start(async () => {
      try {
        const { count, skipped } = await saveGroceries(owner, list.revision, action)
        if ('text' in action) edit({ ...text, [mode]: '' })
        if (action.kind === 'meals') showStock(false)
        tell(
          ('text' in action ? count + ' added' : notice) +
            (skipped ? ' · ' + skipped + ' already listed' : '')
        )
      } catch {
        warn(true)
        tell('Save not confirmed. Check the refreshed list before retrying.')
      }
      router.refresh()
    })
  }
  function row(i: List['items'][number]) {
    return (
      <div className="gro-row" key={i.id}>
        <label>
          <input
            type="checkbox"
            checked={i.checked}
            onChange={() =>
              run({ kind: 'check', id: i.id }, i.checked ? 'Back on your list' : 'In your cart')
            }
          />
          <span>{i.item}</span>
        </label>
        <strong>{i.amount}</strong>
        <button onClick={() => run({ kind: 'pantry', id: i.id }, 'Moved to Pantry')}>
          To pantry
        </button>
      </div>
    )
  }
  return (
    <section className={store ? 'gro gro-store' : 'gro'}>
      <div className="gro-title">
        <h1>{stock ? 'Pantry' : 'Shopping list'}</h1>
        {!store && (
          <button
            disabled={pending}
            onClick={() => {
              confirmTrip(null)
              showStock(!stock)
              tell('')
              warn(false)
            }}
          >
            {stock ? 'Shopping list' : 'Pantry'} · {stock ? remaining.length : list.pantry.length}
          </button>
        )}
      </div>
      <fieldset disabled={pending} aria-busy={pending}>
        <div>
          {!stock && (
            <div className="gro-progress">
              <strong>{remaining.length} to buy</strong>
              <span>{cart.length} in cart</span>
              <button
                className="gro-mode"
                type="button"
                aria-pressed={store}
                onClick={() => {
                  setStore(!store)
                  confirmTrip(null)
                }}
              >
                {store ? 'Exit store mode' : 'Store mode'}
              </button>
              <progress
                aria-label="Items in cart"
                value={cart.length}
                max={list.items.length || 1}
              />
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (text[mode].trim()) run({ kind: mode, text: text[mode] }, '')
            }}
          >
            <input
              ref={input}
              enterKeyHint="done"
              autoComplete="off"
              aria-label={stock ? 'Add pantry staples' : 'Add groceries'}
              placeholder={stock ? 'Rice, salt, olive oil' : '2 avocados, milk, rice'}
              maxLength={3000}
              value={text[mode]}
              onChange={(e) => edit({ ...text, [mode]: e.target.value })}
            />
            <button disabled={!text[mode].trim()}>Add</button>
          </form>
          <p role={error ? 'alert' : 'status'}>
            {pending
              ? 'Saving…'
              : message ||
                (stock
                  ? 'Track what you keep on hand by name.'
                  : store
                  ? 'Tap an item to move it to your cart.'
                  : 'Separate items with commas and press Enter.')}
          </p>
          {!stock && list.finished && (
            <div className="gro-finish">
              Trip finished.{' '}
              <button onClick={() => run({ kind: 'undoClear' }, 'Shopping trip restored')}>
                Undo finish
              </button>
            </div>
          )}
          {stock ? (
            list.pantry.map((i) => (
              <div className="gro-row" key={i.id}>
                <span>{i.item}</span>
                <button
                  onClick={() => run({ kind: 'removeStock', id: i.id }, 'Removed from Pantry')}
                >
                  Remove
                </button>
              </div>
            ))
          ) : (
            <>
              {aisles.map((a) => {
                const group = remaining.filter((i) => aisleFor(i.item) === a)
                return group.length ? (
                  <section key={a}>
                    <h2>{a}</h2>
                    {group.map(row)}
                  </section>
                ) : null
              })}
              {!!cart.length && (
                <section>
                  <h2>In cart</h2>
                  {cart.map(row)}
                </section>
              )}
              {!!list.covered.length && (
                <details>
                  <summary>Already have · {list.covered.length}</summary>
                  {list.covered.join(', ')}
                </details>
              )}
            </>
          )}
          {!stock && !!(list.items.length || list.sources.length || list.covered.length) && (
            <div className="gro-finish">
              {confirmRevision === list.revision ? (
                <>
                  <p>
                    Clear this trip, including {remaining.length} still to buy and {cart.length} in
                    your cart? Your pantry and meal plan stay as they are. Undo is available until
                    the next list change.
                  </p>
                  <button onClick={() => run({ kind: 'complete' }, 'Ready for your next trip')}>
                    Finish and clear
                  </button>{' '}
                  <button onClick={() => confirmTrip(null)}>Keep shopping</button>
                </>
              ) : (
                <button onClick={() => confirmTrip(list.revision)}>Finish trip</button>
              )}
            </div>
          )}
          {!(stock ? list.pantry : list.items).length && (
            <h2>
              {stock
                ? 'Add your first staple'
                : list.covered.length
                ? 'Everything is covered'
                : 'Your list is empty'}
            </h2>
          )}
        </div>
        <aside hidden={stock || store}>
          <MealReview
            key={JSON.stringify([week, scale, meals, list.sources, cooked])}
            {...{ review, week, scale, meals, cooked, run }}
            sources={list.sources}
            pantry={list.pantry.map((p) => p.item)}
          />
          <Link href={'/recipes/planner?week=' + week}>View meal plan →</Link>
        </aside>
      </fieldset>
    </section>
  )
}
