import { notFound, redirect } from 'next/navigation'
import { cookbook } from '@/features/recipes/session'
import { parseFilters } from '@/features/recipes/route-state'
import { weekDates } from '@/features/planner/schedule'
import { AccountPlanner } from '@/features/planner/account'
import { kitchenToday } from '@/lib/planner-utils'
export const metadata = { title: 'Meal planner' }
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; recipe?: string }>
}) {
  const source = await cookbook()
  if (!source) redirect('/recipes')
  if (!('planner' in source)) notFound()
  const { week, recipe } = await searchParams
  const today = kitchenToday()
  const first = await source.journal.weekStart()
  let days: string[]
  try {
    days = weekDates(week || today, first)
  } catch {
    notFound()
  }
  const [plan, templates, list] = await Promise.all([
    source.planner.week(days[0]),
    source.planner.templates(),
    source.listRecipes(parseFilters({})),
  ])
  return (
    <AccountPlanner
      key={source.owner + days[0]}
      owner={source.owner}
      days={days}
      readOnly={!source.writable}
      today={today}
      plan={plan}
      templates={templates}
      recipes={list.items.map(({ id, name }) => ({ id, name }))}
      initial={recipe}
    />
  )
}
