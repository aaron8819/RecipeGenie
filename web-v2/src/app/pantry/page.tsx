import { notFound } from 'next/navigation'
import { accountMode } from '@/features/recipes/local'
import { Pantry } from '@/features/shopping/pantry'
export const metadata = { title: 'Pantry' }
export default function Page() {
  if (accountMode()) notFound()
  return <Pantry />
}
