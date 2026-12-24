"use client"

import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query"
import { historyKeys } from "@/lib/query-keys"
import { getSupabase } from "@/lib/supabase/client"
import { getActivePrincipalId } from "@/lib/principal-session"
import type { Recipe } from "@/types/database"

export function useCookingEvents(recipe: Recipe) {
  return useQuery({
    queryKey: [...historyKeys.all(recipe.user_id), "feedback", recipe.id],
    queryFn: async () => {
      if (getActivePrincipalId() !== recipe.user_id) throw new Error("Account changed.")
      const { data, error } = await getSupabase().from("recipe_history")
        .select("id, date_made, feedback").eq("user_id", recipe.user_id).eq("recipe_uuid", recipe.id)
        .order("date_made", { ascending: false }).order("id", { ascending: false }).limit(20)
      if (error || getActivePrincipalId() !== recipe.user_id) throw new Error("Could not load cooking feedback.")
      return data
    },
  })
}

export function useSaveCookingFeedback(recipe: Recipe) {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, previous, text }: { id: number; previous: string | null; text: string }) => {
      if (getActivePrincipalId() !== recipe.user_id) throw new Error("Account changed.")
      const request = getSupabase().from("recipe_history").update({ feedback: text.trim() || null })
        .eq("id", id).eq("user_id", recipe.user_id).eq("recipe_uuid", recipe.id)
      const { data, error } = await (previous === null ? request.is("feedback", null) : request.eq("feedback", previous))
        .select("id").maybeSingle()
      if (error || !data) throw new Error("Could not confirm your feedback. Check the saved entry before retrying.")
    },
    onSuccess: () => cache.invalidateQueries({ queryKey: historyKeys.all(recipe.user_id) }),
  })
}
