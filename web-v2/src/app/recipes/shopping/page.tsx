import { Inventory } from '@/features/shopping/inventory-view'
import { notFound, redirect } from 'next/navigation'
import { cookbook } from '@/features/recipes/session'
import { dateKey } from '@/lib/planner-utils'
import { weekDates } from '@/features/planner/schedule'
import { Groceries } from '@/features/shopping/groceries'
export const metadata = { title: 'Shopping & Pantry' }
export default async function Page({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const source = await cookbook()
  if (!source) redirect('/recipes')
  if (!('inventory' in source)) notFound()
  const { week } = await searchParams
  const start = weekDates(week || dateKey(new Date()), await source.journal.weekStart())[0]
  if (!source.writable) return <Inventory week={start} data={await source.inventory()} />
  const [res, plan] = await Promise.all([
    source.shopping({ kind: 'read' }),
    source.planner.week(start),
  ])
  if (!res.ok) throw Error('Shopping unavailable')
  const list = await res.json()
  const meals = await Promise.all(
    plan.entries
      .filter((m) => !m.cooked)
      .map(async (m) => {
        const r = await source.getRecipe(m.id)
        if (!r) return null
        return {
          id: r.id,
          title: r.name,
          version: r.revision,
          ingredients: r.ingredients.flatMap((g) => g.items.map((i) => i.name)),
        }
      })
  )
  return (
    <Groceries
      key={source.owner + start}
      owner={source.owner}
      week={start}
      scale={plan.scale}
      list={list}
      meals={meals.filter((m) => m !== null)}
      review={!!week}
      cooked={plan.entries.filter((m) => m.cooked).map((m) => m.id)}
    />
  )
}
