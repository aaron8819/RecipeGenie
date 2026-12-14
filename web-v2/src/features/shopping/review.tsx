import { Photo } from '../../photo'
import { type Basket, type Picked, type Selection } from './list'
import { parts, reason } from './rules'

export function Review({
  pick,
  selected,
  selection,
  basket,
  once,
  expand,
  choose,
  change,
  override,
}: {
  pick: Picked
  selected: boolean
  selection: Selection
  basket: Basket
  once: string[]
  expand: boolean
  choose: () => void
  change: (s: Selection) => void
  override: (ids: string[]) => void
}) {
  const fixed = pick.dish.ingredients.some((i) => 'wording' in i.measure && i.measure.fixed)
  const items = parts(pick, selection).map((part) => ({ ...part, why: reason(part.row, basket) }))
  const included = ({ index, why, row }: (typeof items)[number]) =>
    !selection.omitted.includes(index) && (!why || once.includes(row.id))
  const count = items.filter(included).length
  return (
    <div className="review-meal">
      <label className="shop-choice">
        <input type="checkbox" checked={selected} onChange={choose} />
        <Photo index={pick.dish.photo} />
        {pick.label}
      </label>
      {selected && (
        <details open={expand || undefined}>
          <summary>
            {selection.count} servings · {count} of {items.length} ingredients
          </summary>
          <div className="serving-step">
            <span>Servings</span>
            <button
              aria-label="Decrease servings"
              disabled={fixed || selection.count <= 1}
              onClick={() => change({ ...selection, count: selection.count - 1 })}
            >
              −
            </button>
            <b>{selection.count}</b>
            <button
              aria-label="Increase servings"
              disabled={fixed || selection.count >= 100}
              onClick={() => change({ ...selection, count: selection.count + 1 })}
            >
              +
            </button>
          </div>
          {fixed && <p>Some amounts are text. Edit the recipe to scale it.</p>}
          {items.map((part) => {
            const { row, index, why, ingredient } = part
            const checked = included(part)
            return (
              <label key={index} className="review-line">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {
                    if (!checked && why && !once.includes(row.id)) override([...once, row.id])
                    const omitted = selection.omitted.filter((x) => x !== index)
                    change({ ...selection, omitted: checked ? [...omitted, index] : omitted })
                  }}
                />
                <span>
                  {ingredient.name}
                  {ingredient.alternatives && (
                    <small>or {ingredient.alternatives.join(' or ')}</small>
                  )}
                  <small>
                    {[
                      ingredient.section,
                      ingredient.optional ? 'Optional' : '',
                      why,
                      why && checked ? 'Buying this trip' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                <b>{row.amount}</b>
              </label>
            )
          })}
        </details>
      )}
    </div>
  )
}
