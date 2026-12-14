import { parseFilters, type Params } from '@/features/recipes/route-state'
import { cookbook, Login, testRecipeAccess } from '@/features/recipes/session'
import { RecipeList, SampleList } from '@/features/recipes/recipe-list'
export const metadata = { title: 'Recipe box' }
export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const source = await cookbook()
  if (!source) return <Login status={(await searchParams).login} />
  const f = parseFilters(await searchParams)
  if (source.owner === 'sample') return <SampleList f={f} />
  return (
    <RecipeList
      key={source.owner}
      qualification={await testRecipeAccess()}
      writable={'writable' in source && source.writable}
      owner={source.owner}
      f={f}
      {...await source.listRecipes(f)}
    />
  )
}
