"use client"

import { useQuery } from "@tanstack/react-query"
import { useAuthContext } from "@/lib/auth-context"
import { calendar, groupMeals, type Meal } from "@/lib/kitchen-journal"
import { historyKeys, principalId } from "@/lib/query-keys"
import { getSupabase } from "@/lib/supabase/client"

export function useKitchenJournal(today: Date, first: number, enabled: boolean) {
  const { user, loading } = useAuthContext()
  const owner = principalId(user?.id)
  const range = calendar(today, first)
  const start = range.start.toISOString()
  const end = range.end.toISOString()
  return useQuery({
    queryKey: [...historyKeys.list(owner), "journal", start, end],
    enabled: enabled && !loading && !!user,
    refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      const meals: Meal[] = []
      const supabase = getSupabase()
      const pageSize = 200
      for (;;) {
        const { data, error, count } = await supabase.from("recipe_history")
          .select("id,user_id,recipe_uuid,date_made", { count: "exact" })
          .eq("user_id", owner)
          .gte("date_made", start)
          .lt("date_made", end)
          .order("date_made", { ascending: false })
          .order("id", { ascending: false })
          .range(meals.length, meals.length + pageSize - 1)
          .abortSignal(signal)
        if (error) throw error
        for (const row of data) {
          if (row.user_id !== owner) throw Error("Unexpected history owner")
          meals.push({ id: row.id, recipe: row.recipe_uuid, at: row.date_made })
        }
        if (count === meals.length || (!data.length && count === null)) break
        if (!data.length || (count !== null && count < meals.length)) throw Error("History changed")
      }
      return groupMeals(range, meals)
    },
  })
}
