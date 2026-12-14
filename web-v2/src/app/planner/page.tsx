import { notFound } from 'next/navigation'
import { localMode } from '@/features/recipes/local'
import { type Params } from '@/features/recipes/route-state'
import { Planner } from '@/features/planner/planner'
export const metadata = { title: 'Meal planner' }
export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  if (localMode()) notFound()
  const { week } = await searchParams
  return <Planner week={typeof week === 'string' ? week : ''} />
}
