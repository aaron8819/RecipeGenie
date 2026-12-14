'use client'
import Link from 'next/link'
import { useState } from 'react'
import { scaleAll } from '../../domain/quantities/quantity'
import { yieldLabel, type Recipe } from './model'
export function Checklist({
  recipe,
  groups,
  base,
  kind,
}: {
  recipe?: string
  groups: Recipe['ingredients']
  base: number
  kind: Recipe['kind']
}) {
  const measures = groups.flatMap((g) => g.items.map((i) => i.measure))
  const [display, setDisplay] = useState(() => ({
    count: base,
    amounts: scaleAll(measures, base, base),
  }))
  const [error, setError] = useState(false)
  const [checked, setChecked] = useState<string[]>([])
  function change(count: number) {
    try {
      const amounts = scaleAll(measures, base, count)
      setDisplay({ count, amounts })
      setChecked([])
      setError(false)
    } catch {
      setError(true)
    }
  }
  const { count, amounts } = display
  let offset = 0
  return (
    <aside>
      <h2>Ingredients</h2>
      <div className="counter">
        <button aria-label="Decrease yield" disabled={count <= 1} onClick={() => change(count - 1)}>
          −
        </button>
        <output>{yieldLabel({ kind, yield: count })}</output>
        <button
          aria-label="Increase yield"
          disabled={count >= 100}
          onClick={() => change(count + 1)}
        >
          +
        </button>
      </div>
      {recipe && (
        <Link className="shop-recipe" href={'/shopping?recipe=' + recipe + '&servings=' + count}>
          Add to shopping →
        </Link>
      )}
      {error && <p role="alert">Unable to scale all amounts. The previous yield is still shown.</p>}
      <div className="progress">
        <span aria-live="polite">
          {checked.length} of {amounts.length} ready
        </span>
        <button
          onClick={() => {
            change(base)
            setChecked([])
          }}
        >
          Reset
        </button>
      </div>
      {groups.map((g, s) => (
        <section key={s}>
          {g.label && <h3>{g.label}</h3>}
          {g.items.map((i, j) => {
            const key = [count, s, j].join('-')
            const active = checked.includes(key)
            return (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={active}
                  onChange={() =>
                    setChecked(active ? checked.filter((v) => v !== key) : [...checked, key])
                  }
                />
                <span>
                  <b>{amounts[offset++]}</b> {i.name}
                  {i.alternatives && <em>or {i.alternatives.join(' or ')}</em>}
                </span>
              </label>
            )
          })}
        </section>
      ))}
    </aside>
  )
}
