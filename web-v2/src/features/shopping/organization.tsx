import { useState } from 'react'
import { aisles } from './list'
export function Organization({
  order,
  close,
  apply,
}: {
  order: string[]
  close: () => void
  apply: (next: string[]) => void
}) {
  const [draft, set] = useState(order)
  const [name, edit] = useState('')
  function move(i: number, j: number) {
    const next = [...draft]
    next.splice(j, 0, ...next.splice(i, 1))
    set(next)
  }
  return (
    <dialog
      aria-label="Arrange aisles"
      ref={(el) => {
        if (el && !el.open) el.showModal()
      }}
      onCancel={close}
    >
      <div className="shop-title">
        <h2>Arrange aisles</h2>
        <button aria-label="Close" onClick={close}>
          ×
        </button>
      </div>
      <p>Match your store’s layout. Tap an item on your list to change its aisle.</p>
      {draft.map((a, i) => (
        <div key={a} className="stock-row">
          <span>{a}</span>
          <button aria-label={'Move ' + a + ' up'} disabled={!i} onClick={() => move(i, i - 1)}>
            ↑
          </button>
          <button
            aria-label={'Move ' + a + ' down'}
            disabled={i === draft.length - 1}
            onClick={() => move(i, i + 1)}
          >
            ↓
          </button>
        </div>
      ))}
      <form
        className="quick-add"
        onSubmit={(e) => {
          e.preventDefault()
          set([...draft, name.trim()])
          edit('')
        }}
      >
        <div className="quick-field">
          <input
            value={name}
            aria-label="New aisle"
            placeholder="New aisle"
            maxLength={32}
            onChange={(e) => edit(e.target.value)}
          />
          <button
            disabled={
              !name.trim() ||
              [...draft, 'In pantry', 'Usually skip', 'In cart'].some(
                (a) => a.toLowerCase() === name.trim().toLowerCase()
              )
            }
          >
            Add
          </button>
        </div>
      </form>
      <button onClick={() => set([...aisles, ...draft.filter((a) => !aisles.includes(a))])}>
        Reset order
      </button>
      <div className="shop-save">
        <button className="shop-primary" onClick={() => apply(draft)}>
          Save order
        </button>
      </div>
    </dialog>
  )
}
