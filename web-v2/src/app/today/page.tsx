import { notFound } from 'next/navigation'
import { localMode } from '@/features/recipes/local'
import { Planner } from '@/features/planner/planner'
export const metadata = { title: 'Today' }
export default function Page() {
  if (localMode()) notFound()
  return <Planner week="" daily />
}
