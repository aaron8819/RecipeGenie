'use client'
import { useState } from 'react'
import { nameKey } from './quick-add'
import type { Action } from './command'
export type Meal = { id: string; title: string; version: string; ingredients: string[] }
export type Source = {
  id: string
  title: string
  version?: string
  ordinals?: number[]
  scale: number
}
export function MealReview({
  review,
  week,
  scale,
  meals,
  cooked,
  sources,
  pantry,
  run,
}: {
  review: boolean
  week: string
  scale: number
  meals: Meal[]
  cooked: string[]
  sources: Source[]
  pantry: string[]
  run: (action: Action, notice: string) => void
}) {
  const [choices, set] = useState<Record<string, number[]>>({})
  const [removing, remove] = useState('')
  const selected = Object.keys(choices)
  const stocked = new Set(pantry.map(nameKey))
  const existing = new Map(sources.map((s) => [s.id, s]))
  const other = sources.filter((s) => !meals.some((m) => m.id === s.id))
  const changed = meals.filter((m) => {
    const old = existing.get(m.id)
    return old && (old.version !== m.version || old.scale !== scale)
  })
  function choose(id: string, values: number[] | null) {
    const next = { ...choices }
    if (values === null) delete next[id]
    else next[id] = values
    set(next)
  }
  function detach(s: Source) {
    return removing === s.id ? (
      <div>
        <p>Remove this meal’s contribution? Manual groceries and other meals stay on the list.</p>
        <button onClick={() => run({ kind: 'detach', id: s.id }, 'Meal removed from shopping')}>
          Remove from list
        </button>{' '}
        <button onClick={() => remove('')}>Cancel</button>
      </div>
    ) : (
      <button className="gro-link" onClick={() => remove(s.id)}>
        Remove meal
      </button>
    )
  }
  return (
    <details open={review || !!changed.length}>
      <summary>Shop your week</summary>
      <p>
        Week of {week} · {scale}×
      </p>
      {changed.length > 0 && (
        <p role="status">{changed.length} meals changed. Review ingredients to update your list.</p>
      )}
      {meals.map((m) => {
        const old = existing.get(m.id)
        const changedRecipe = old && old.version !== m.version
        const defaults =
          old?.ordinals && !changedRecipe
            ? old.ordinals
            : m.ingredients.flatMap((name, i) => (stocked.has(nameKey(name)) ? [] : [i]))
        const active = choices[m.id]
        return (
          <div className="gro-meal" key={m.id}>
            <label>
              <input
                type="checkbox"
                checked={!!active}
                onChange={() => choose(m.id, active ? null : defaults)}
              />
              <span>
                {m.title}
                <small>
                  {changedRecipe
                    ? 'Recipe changed · review again'
                    : old
                    ? old.scale !== scale
                      ? 'Scale changed · update'
                      : 'On list · edit ingredients'
                    : m.ingredients.length + ' ingredients'}
                </small>
              </span>
            </label>
            {active && (
              <div className="gro-picks">
                {m.ingredients.map((name, i) => (
                  <label key={i}>
                    <input
                      type="checkbox"
                      checked={active.includes(i)}
                      onChange={() =>
                        choose(
                          m.id,
                          active.includes(i)
                            ? active.filter((j) => j !== i)
                            : [...active, i].sort((a, b) => a - b)
                        )
                      }
                    />
                    <span>
                      {name}
                      {stocked.has(nameKey(name)) ? ' · in pantry' : ''}
                    </span>
                  </label>
                ))}
                {!active.length && <p>Choose at least one ingredient.</p>}
              </div>
            )}
            {old && detach(old)}
          </div>
        )
      })}
      {selected.length > 0 && (
        <button
          disabled={selected.some((id) => !choices[id].length)}
          onClick={() =>
            run(
              {
                kind: 'meals',
                ids: selected,
                choices,
                week,
                scale,
                versions: Object.fromEntries(
                  meals.filter((m) => choices[m.id]).map((m) => [m.id, m.version])
                ),
              },
              'Meal choices saved'
            )
          }
        >
          {selected.some((id) => existing.has(id)) ? 'Update list' : 'Add meals'} ·{' '}
          {selected.length}
        </button>
      )}
      {!meals.length && <p>No uncooked meals this week.</p>}
      {!!other.length && (
        <details>
          <summary>Other meals on list · {other.length}</summary>
          {other.map((s) => (
            <div className="gro-meal" key={s.id}>
              {s.title}
              <small>{cooked.includes(s.id) ? 'Cooked' : 'Outside this week'}</small>
              {detach(s)}
            </div>
          ))}
        </details>
      )}
    </details>
  )
}
