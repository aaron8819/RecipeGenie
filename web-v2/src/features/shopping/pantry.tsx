'use client'
import Link from 'next/link'
import { useState } from 'react'
import { aisles, toggle } from './list'
import { useBasket } from './use-basket'
import { aisleFor, nameKey, parseDraft } from './quick-add'
import { families, stockName } from './rules'
import './shopping.css'

export function Pantry() {
  const state = useBasket()
  const [query, search] = useState('')
  const [draft, edit] = useState('')
  const [skip, switchTab] = useState(false)
  const [hint, setHint] = useState('')
  if (!state.basket) return <p role="status">{state.error || 'Opening pantry…'}</p>
  const { basket: b, save } = state
  const { staples = [], excluded = [], families: enabled = [] } = b
  const items = skip ? excluded : staples
  const field = skip ? 'excluded' : 'staples'
  const records = [
    ...items.map((name) => ({ name, legacy: false })),
    ...(skip ? [] : b.pantry.map((name) => ({ name, legacy: true }))),
  ]
  const filtered = records
    .map((r) => ({ ...r, label: r.legacy ? stockName(r.name) : r.name }))
    .filter((r) => nameKey(r.label).includes(nameKey(query)))
  return (
    <div className="shopping pantry">
      <div className="shop-head">
        <h1>Pantry</h1>
        <Link href="/shopping">Shopping list →</Link>
      </div>
      <div className="shop-grid">
        <aside className="shop-tools shop-plan">
          <h2>Always skip</h2>
          <p>Leave these staples off recipe lists. You can still buy them for one trip.</p>
          {Object.keys(families).map((f) => (
            <label key={f} className="review-line">
              <input
                type="checkbox"
                checked={enabled.includes(f)}
                onChange={() =>
                  save({ ...b, families: toggle(enabled, f) }, 'Shopping defaults updated')
                }
              />
              {f} variants
            </label>
          ))}
        </aside>
        <div className="shop-list">
          <div className="stock-tabs">
            {[false, true].map((tab) => (
              <button
                key={String(tab)}
                aria-pressed={skip === tab}
                onClick={() => {
                  switchTab(tab)
                  search('')
                  edit('')
                  setHint('')
                }}
              >
                {tab ? 'Usually skip' : 'On hand'} ·{' '}
                {tab ? excluded.length : staples.length + b.pantry.length}
              </button>
            ))}
          </div>
          <p>
            {skip
              ? 'Add words or phrases to skip in recipes. “Oil” matches olive oil too.'
              : 'Add ingredients you have enough of. Remove them when you run out.'}
          </p>
          <form
            className="quick-add"
            onSubmit={(e) => {
              e.preventDefault()
              const names = parseDraft(
                draft,
                records.map((r) => (r.legacy ? stockName(r.name) : r.name))
              ).added.map((i) => i.name)
              if (!names.length) {
                setHint('Enter a new item.')
                return
              }
              if (save({ ...b, [field]: [...items, ...names] }, names.join(', ') + ' added')) {
                edit('')
                search('')
                setHint('')
              }
            }}
          >
            <div className="quick-field">
              <input
                aria-label={skip ? 'Add exclusion' : 'Add to pantry'}
                placeholder={skip ? 'Vanilla, cumin…' : 'Olive oil, Arborio rice, garlic…'}
                value={draft}
                onChange={(e) => {
                  edit(e.target.value)
                  setHint('')
                }}
              />
              <button>＋ Add</button>
            </div>
            {hint && <p role="status">{hint}</p>}
          </form>
          {records.length > 0 && (
            <input
              type="search"
              className="stock-search"
              aria-label="Search pantry"
              placeholder="Search this list"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          )}
          {!filtered.length && (
            <div className="shop-empty">
              <h2>
                {query ? 'No matches' : skip ? 'No skipped ingredients' : 'What’s in your kitchen?'}
              </h2>
              <p>
                {query
                  ? 'Try a shorter search.'
                  : 'Type a few ingredients above, separated by commas.'}
              </p>
            </div>
          )}
          {(b.order ?? aisles).map((a) => {
            const group = filtered
              .filter((r) => aisleFor(r.label, b.preferences) === a)
              .sort((x, y) => x.label.localeCompare(y.label))
            if (!group.length) return null
            return (
              <section key={a} className="shop-group">
                <h2>
                  {a}
                  <span>{group.length}</span>
                </h2>
                {group.map((r) => (
                  <div className="stock-row" key={String(r.legacy) + r.name}>
                    <span>{r.label}</span>
                    <button
                      aria-label={'Remove ' + r.label}
                      onClick={() =>
                        save(
                          r.legacy
                            ? { ...b, pantry: toggle(b.pantry, r.name) }
                            : { ...b, [field]: toggle(items, r.name) },
                          r.label + ' removed'
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </section>
            )
          })}
        </div>
      </div>
      {(state.message || state.error) && (
        <div className="shop-notice" role="status">
          {state.error || state.message}
          {state.message && <button onClick={state.undo}>Undo</button>}
          <button aria-label="Dismiss" onClick={state.dismiss}>
            ×
          </button>
        </div>
      )}
    </div>
  )
}
