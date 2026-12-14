import { notFound } from 'next/navigation'
import { localMode } from '@/features/recipes/local'
import { Pantry } from '@/features/shopping/pantry'
export const metadata = { title: 'Pantry' }
export default function Page() {
  if (localMode()) notFound()
  return <Pantry />
}
