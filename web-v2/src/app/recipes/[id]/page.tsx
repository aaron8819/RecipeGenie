import { notFound } from 'next/navigation'
import { cookbook, Login, testRecipeAccess } from '@/features/recipes/session'
import type { Params } from '@/features/recipes/route-state'
import { Article, SampleRecipe } from '@/features/recipes/article'
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Params>
}) {
  const source = await cookbook()
  if (!source) return <Login />

  const { id } = await params
  const r = await source.getRecipe(id)
  const query = await searchParams
  const qualification = await testRecipeAccess()
  if (source.owner === 'sample') return <SampleRecipe key={id} id={id} initial={r} query={query} />
  if (!r) notFound()
  return (
    <Article
      key={source.owner + id}
      account={('writable' in source && source.writable) ||
        qualification?.id === id ? source.owner : undefined}
      qualification={qualification}
      r={r}
      query={query}
    />
  )
}
