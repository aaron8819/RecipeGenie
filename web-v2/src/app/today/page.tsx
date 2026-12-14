import { notFound } from 'next/navigation'
import { accountMode } from '@/features/recipes/local'
import { Planner } from '@/features/planner/planner'
export const metadata = { title: 'Today' }
export default function Page() {
  if (accountMode()) notFound()
  return <Planner week="" daily />
}
