import { notFound } from 'next/navigation'
import { accountMode } from '@/features/recipes/local'
import { Shopping } from '@/features/shopping/shopping'
export const metadata = { title: 'Shopping' }
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ recipe?: string; servings?: string; week?: string | string[] }>
}) {
  if (accountMode()) notFound()
  const { week, recipe, servings } = await searchParams
  return (
    <Shopping
      request={typeof recipe === 'string' ? recipe : ''}
      servings={Number(servings)}
      week={typeof week === 'string' ? week : ''}
    />
  )
}
