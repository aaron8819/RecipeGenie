"use client"

import { useQuery } from "@tanstack/react-query"
import { PRINCIPAL_QUERY_ROOT } from "@/lib/query-keys"
import { getSupabase } from "@/lib/supabase/client"
import { useAuthContext } from "@/lib/auth-context"
import { readImportSource } from "@/lib/recipe-import-source"
import type { Recipe } from "@/types/database"

export function useRecipeSource(recipe: Recipe) {
  const { user, loading } = useAuthContext()
  const active = !loading && user?.id === recipe.user_id
  const source = useQuery({
    enabled: active,
    queryKey: [PRINCIPAL_QUERY_ROOT, recipe.user_id, "import-source", recipe.id, recipe.created_at],
    queryFn: async () => {
      const { data, error } = await getSupabase().from("recipes").select("import_source")
        .eq("user_id", recipe.user_id).eq("recipe_uuid", recipe.id).single()
      if (error) throw error
      return readImportSource(data.import_source)
    },
  })
  return { active, source }
}
