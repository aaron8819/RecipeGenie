'use client'
import { useRef, useState } from 'react'
import { aisles, nameKey, parseDraft } from './quick-add'
import type { Extra } from './list'

export function QuickAdd({
  existing,
  preferences,
  add,
}: {
  existing: string[]
  preferences?: Record<string, string>
  add: (items: Extra[], message: string) => boolean
}) {
  const [draft, setDraft] = useState('')
  const [feedback, setFeedback] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const { added, duplicates } = parseDraft(draft, existing, preferences)
  const duplicateText =
    duplicates.length === 1
      ? duplicates[0] + ' is already on the list'
      : duplicates.length + ' already on the list'
  const hint =
    added.length === 1
      ? added[0].aisle
      : added.length > 1
      ? added.length + ' items'
      : duplicates.length
      ? duplicateText
      : feedback || 'Separate items with commas or paste a list.'
  return (
    <form
      className="quick-add"
      onSubmit={(event) => {
        event.preventDefault()
        if (!added.length) {
          setFeedback(duplicates.length ? duplicateText : 'Enter a grocery item.')
          if (duplicates.length) input.current?.select()
          input.current?.focus()
          return
        }
        const summary =
          added.length === 1
            ? 'Added ' + added[0].name + ' to ' + added[0].aisle
            : added.length + ' items added'
        const message = duplicates.length ? summary + ' · ' + duplicateText : summary
        if (
          add(
            added.map((item) => ({ ...item, id: crypto.randomUUID() })),
            message
          )
        ) {
          setDraft('')
          setFeedback('')
        }
        input.current?.focus()
      }}
    >
      <div className="quick-field">
        <input
          ref={input}
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          aria-label="Add groceries"
          placeholder="Milk, eggs, 2 apples…"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            setFeedback('')
          }}
          onPaste={(e) => {
            const value = e.clipboardData.getData('text')
            if (!/[\r\n]/.test(value)) return
            e.preventDefault()
            const field = e.currentTarget
            field.setRangeText(
              value.replace(/[\r\n]+/g, ', '),
              field.selectionStart ?? 0,
              field.selectionEnd ?? 0,
              'end'
            )
            setDraft(field.value)
          }}
        />
        <button type="submit" aria-label="Add groceries to list">
          ＋ Add
        </button>
      </div>
      <span role="status">{hint}</span>
    </form>
  )
}

export function EditExtra({
  order = aisles,
  item,
  others,
  onSave,
}: {
  order?: string[]
  item: Extra
  others: string[]
  onSave: (next: Extra) => void
}) {
  const [error, setError] = useState('')
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        const name = String(values.get('name')).trim()
        if (!name) return setError('Enter an item name.')
        if (
          nameKey(name) !== nameKey(item.name) &&
          others.some((other) => nameKey(other) === nameKey(name))
        )
          return setError('That item is already on the list.')
        onSave({
          ...item,
          name,
          amount: String(values.get('amount')).trim(),
          aisle: String(values.get('aisle')),
        })
      }}
    >
      <label>
        Item
        <input name="name" defaultValue={item.name} required />
      </label>
      <label>
        Quantity (optional)
        <input name="amount" defaultValue={item.amount} />
      </label>
      <label>
        Aisle
        <select name="aisle" defaultValue={item.aisle}>
          {order.map((aisle) => (
            <option key={aisle}>{aisle}</option>
          ))}
        </select>
      </label>
      <p>Changing the aisle also sets it for future quick adds in this browser.</p>
      {error && <p role="alert">{error}</p>}
      <button className="shop-primary">Save changes</button>
    </form>
  )
}
