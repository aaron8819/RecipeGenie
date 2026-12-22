'use client'
import { usePathname } from 'next/navigation'
export default function Loading() {
  const path = usePathname()
  const label =
    path === '/recipes/shopping'
      ? 'Shopping list'
      : path === '/recipes/planner'
      ? 'Meal planner'
      : path === '/recipes'
      ? 'Recipe box'
      : 'Recipe'
  return (
    <section role="status" aria-label={'Opening ' + label}>
      <h2>{label}</h2>
      {[1, 2, 3].map((i) => (
        <div key={i} className="opening-row" aria-hidden="true" />
      ))}
    </section>
  )
}
