import Link from 'next/link'
import type { readInventory } from './inventory'
import './inventory.css'
export function Inventory({
  data,
  week,
}: {
  data: Awaited<ReturnType<typeof readInventory>>
  week: string
}) {
  const { items, pantry, warning } = data
  return (
    <div className="inventory">
      <div className="inventory-title">
        <h1>Shopping list</h1>
        <a href="#stock">Pantry · {pantry.length} ↓</a>
      </div>
      <div className="inventory-layout">
        <div>
          <div className="inventory-summary">
            <strong>Saved trip</strong>
            <Link href={'/recipes/planner?week=' + week}>View meal plan →</Link>
          </div>
          {warning && <p role="alert">{warning}</p>}
          {!warning && !items.length && <p>No groceries on your list.</p>}
          {['To buy', 'Review', 'In cart', 'Already have', 'Excluded'].map((status) => {
            const group = items.filter((item) => item.status === status)
            if (!group.length) return null
            return (
              <section key={status}>
                <h2>
                  {status} · {group.length}
                </h2>
                <ul>
                  {group.map((item) => (
                    <li key={item.id}>
                      <div>
                        {item.name}
                        <small>{item.sources.join(' · ')}</small>
                      </div>
                      <strong>{item.amount}</strong>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
        <aside id="stock" tabIndex={-1}>
          <h2>Pantry</h2>
          {pantry.length ? (
            <ul>
              {pantry.map((name, i) => (
                <li key={i}>{name}</li>
              ))}
            </ul>
          ) : (
            <p>No staples saved.</p>
          )}
          <a href="#content">Back to list ↑</a>
        </aside>
      </div>
    </div>
  )
}
