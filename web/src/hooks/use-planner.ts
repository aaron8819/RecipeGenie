"use client"

import { useMemo, useRef } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import type { Recipe, RecipeHistory, RecipeHistoryStatsRow, WeeklyPlan } from "@/types/database"
import { generateMealPlan, getSwapRecipe, autoAssignDays } from "@/lib/meal-planner"
import { useAuthContext } from "@/lib/auth-context"
import { getSupabase } from "@/lib/supabase/client"
import { useCategories, useUpdateUserConfig, useUserConfig } from "@/hooks/shared/user-config"
import { historyKeys, plannerKeys, principalId, recipeKeys } from "@/lib/query-keys"
import {
  mapRecipeHistoryRow,
  mapRecipeRows,
  mapWeeklyPlanRow,
  type RecipeRow,
} from "@/lib/recipe-identity"

type DirectWeeklyPlanWrite = {
  weekDate: string
  recipeIds?: string[]
  dayAssignments?: Record<string, number> | null
  madeRecipeIds?: string[]
  scale?: number
  refreshGeneratedAt?: boolean
}

export function toWeeklyPlanDayAssignmentsPayload(
  dayAssignments: Record<string, number> | null | undefined
): Record<string, number> {
  return dayAssignments ?? {}
}

export { useUpdateUserConfig, useUserConfig } from "@/hooks/shared/user-config"

async function fetchExistingWeeklyPlan(userId: string, weekDate: string) {
  const supabase = getSupabase()
  const { data, error } = await supabase
    .from("weekly_plans")
    .select("*")
    .eq("user_id", userId)
    .eq("week_date", weekDate)
    .maybeSingle()

  if (error) throw error
  return data ? mapWeeklyPlanRow(data) : null
}

async function persistWeeklyPlanDirect(userId: string, write: DirectWeeklyPlanWrite) {
  const supabase = getSupabase()
  const existingPlan = await fetchExistingWeeklyPlan(userId, write.weekDate)

  const payload = {
    user_id: userId,
    week_date: write.weekDate,
    recipe_uuids: write.recipeIds ?? existingPlan?.recipe_ids ?? [],
    day_assignment_recipe_uuids: toWeeklyPlanDayAssignmentsPayload(
      write.dayAssignments !== undefined
        ? write.dayAssignments
        : existingPlan?.day_assignments
    ),
    made_recipe_uuids: write.madeRecipeIds ?? existingPlan?.made_recipe_ids ?? [],
    scale: write.scale ?? existingPlan?.scale ?? 1.0,
    generated_at:
      write.refreshGeneratedAt
        ? new Date().toISOString()
        : (existingPlan?.generated_at ?? new Date().toISOString()),
  }

  const { error } = await supabase
    .from("weekly_plans")
    .upsert(payload, { onConflict: "user_id,week_date" })

  if (error) throw error

  return existingPlan
}

export function getRecipeHistoryQueryKey(userId: string) {
  return historyKeys.list(userId)
}

export function getRecentRecipeHistoryQueryKey(userId: string, daysBack: number) {
  return historyKeys.recent(userId, daysBack)
}

export function getRecipeHistoryStatsQueryKey(userId: string) {
  return historyKeys.stats(userId)
}

function buildHistoryStats(history: RecipeHistory[]): RecipeHistoryStatsRow[] {
  const stats = new Map<string, { times: number; lastMade: string }>()

  for (const entry of history) {
    const existing = stats.get(entry.recipe_id)
    if (!existing) {
      stats.set(entry.recipe_id, { times: 1, lastMade: entry.date_made })
      continue
    }

    existing.times += 1
    if (new Date(entry.date_made).getTime() > new Date(existing.lastMade).getTime()) {
      existing.lastMade = entry.date_made
    }
  }

  return Array.from(stats.entries()).map(([recipe_id, value]) => ({
    recipe_id,
    times_made: value.times,
    last_made: value.lastMade,
  }))
}

function applyMarkedHistoryStats(
  previousStats: RecipeHistoryStatsRow[] | undefined,
  recipeId: string,
  dateMade: string
): RecipeHistoryStatsRow[] {
  const stats = [...(previousStats || [])]
  const index = stats.findIndex((entry) => entry.recipe_id === recipeId)

  if (index === -1) {
    stats.unshift({
      recipe_id: recipeId,
      times_made: 1,
      last_made: dateMade,
    })
    return stats
  }

  const existing = stats[index]
  stats[index] = {
    ...existing,
    times_made: existing.times_made + 1,
    last_made:
      new Date(dateMade).getTime() > new Date(existing.last_made).getTime()
        ? dateMade
        : existing.last_made,
  }
  return stats
}

function applyUnmarkedHistoryStats(
  previousStats: RecipeHistoryStatsRow[] | undefined,
  nextHistory: RecipeHistory[] | undefined,
  recipeId: string
): RecipeHistoryStatsRow[] | undefined {
  if (nextHistory) {
    return buildHistoryStats(nextHistory)
  }

  if (!previousStats) return previousStats

  const stats = [...previousStats]
  const index = stats.findIndex((entry) => entry.recipe_id === recipeId)
  if (index === -1) return stats

  const existing = stats[index]
  if (existing.times_made <= 1) {
    stats.splice(index, 1)
    return stats
  }

  stats[index] = {
    ...existing,
    times_made: existing.times_made - 1,
  }
  return stats
}

/**
 * Hook to fetch weekly plan for a specific week
 */
export function useWeeklyPlan(weekDate: string) {
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useQuery({
    queryKey: plannerKeys.week(ownerUserId, weekDate),
    queryFn: async () => {
      const emptyPlan: WeeklyPlan = {
        user_id: user?.id || "",
        week_date: weekDate,
        recipe_ids: [],
        made_recipe_ids: [],
        day_assignments: null,
        scale: 1.0,
        generated_at: "",
      }

      const supabase = getSupabase()
      const { data, error } = await supabase
        .from("weekly_plans")
        .select("*")
        .eq("user_id", user!.id)
        .eq("week_date", weekDate)
        .maybeSingle()

      if (error) throw error
      return data ? mapWeeklyPlanRow(data) : emptyPlan
    },
    enabled: !!weekDate && !!user,
  })
}

/**
 * Hook to fetch all recipes for a weekly plan
 */
export function useWeeklyPlanRecipes(recipeIds: string[]) {
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useQuery({
    queryKey: recipeKeys.weekly(ownerUserId, recipeIds),
    queryFn: async () => {
      if (recipeIds.length === 0) return []

      const supabase = getSupabase()
      const { data, error } = await supabase
        .from("recipes")
        .select("*")
        .eq("user_id", user!.id)
        .in("recipe_uuid", recipeIds)

      if (error) throw error
      const recipes = mapRecipeRows(data as RecipeRow[] | null)

      // Preserve order according to recipeIds array
      const recipeMap = new Map(recipes.map((r) => [r.id, r]))
      return recipeIds.map((id) => recipeMap.get(id)).filter((r): r is Recipe => r !== undefined)
    },
    enabled: recipeIds.length > 0 && !!user,
  })
}

/**
 * Hook to fetch only recent recipe history used for planner recency behavior.
 */
export function useRecentRecipeHistory() {
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)
  const { data: config } = useUserConfig()
  const daysBack = config?.history_exclusion_days ?? 14

  return useQuery({
    queryKey: getRecentRecipeHistoryQueryKey(ownerUserId, daysBack),
    queryFn: async () => {
      const supabase = getSupabase()
      const cutoff = new Date()
      cutoff.setDate(cutoff.getDate() - daysBack)
      const { data, error } = await supabase
        .from("recipe_history")
        .select("id, user_id, recipe_id, recipe_uuid, date_made")
        .eq("user_id", user!.id)
        .gte("date_made", cutoff.toISOString())
        .order("date_made", { ascending: false })
        .limit(500)

      if (error) throw error
      return (data || []).map(mapRecipeHistoryRow)
    },
    enabled: !!user,
  })
}

/**
 * Hook to fetch aggregate history stats for all recipes.
 */
export function useRecipeHistoryStats() {
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useQuery({
    queryKey: getRecipeHistoryStatsQueryKey(ownerUserId),
    queryFn: async () => {
      const supabase = getSupabase()
      const { data, error } = await supabase.rpc("get_recipe_history_stats")

      if (error) throw error
      return (data as RecipeHistoryStatsRow[]) || []
    },
    enabled: !!user,
  })
}

/**
 * Hook to get categories enabled for the planner
 * Returns all categories if enabled_planner_categories is null (not configured)
 * Returns filtered subset if enabled_planner_categories is set
 */
export function usePlannerCategories() {
  const { data: config } = useUserConfig()
  const { data: allCategories } = useCategories()

  return useMemo(() => {
    if (!config || !allCategories) return []

    // If enabled_planner_categories is null, return all categories (default)
    if (config.enabled_planner_categories === null) {
      return allCategories
    }

    // Otherwise, filter to only enabled categories (maintains order from allCategories)
    const enabledSet = new Set(config.enabled_planner_categories)
    return allCategories.filter(cat => enabledSet.has(cat))
  }, [config, allCategories])
}

/**
 * Hook to generate a new meal plan
 */
export function useGenerateMealPlan() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useMutation({
    mutationFn: async ({ weekDate, selection }: { weekDate: string; selection: Record<string, number> }) => {
      const supabase = getSupabase()

      // Fetch everything except history first so the history query can use the configured window.
      const [
        { data: recipes, error: recipesError },
        { data: config, error: configError },
        { data: existingPlan },
      ] = await Promise.all([
        supabase.from("recipes").select("recipe_uuid, category, name").eq("user_id", user!.id),
        supabase
          .from("user_config")
          .select("history_exclusion_days, excluded_days, preferred_days, auto_assign_days, enabled_planner_categories")
          .single(),
        supabase
          .from("weekly_plans")
          .select("*")
          .eq("user_id", user!.id)
          .eq("week_date", weekDate)
          .maybeSingle(),
      ])
      if (recipesError) throw recipesError
      if (configError && configError.code !== "PGRST116") throw configError

      const typedPlan = existingPlan ? mapWeeklyPlanRow(existingPlan) : null
      const madeRecipeIds = typedPlan?.made_recipe_ids || []
      const existingDayAssignments = typedPlan?.day_assignments || null

      // If regenerating and we need to preserve made recipes, filter them out from selection
      let recipesToGenerate = (recipes || []).map((recipe) => ({
        ...recipe,
        id: recipe.recipe_uuid,
      })) as unknown as Recipe[]
      let preservedRecipeIds: string[] = []

      if (existingPlan && madeRecipeIds.length > 0) {
        // Preserve recipes that are marked as made
        preservedRecipeIds = madeRecipeIds
        // Remove preserved recipes from the pool for generation
        recipesToGenerate = recipesToGenerate.filter((r) => !preservedRecipeIds.includes(r.id))
      }

      // Filter selection to only include enabled categories
      const typedConfig = config as {
        history_exclusion_days?: number
        excluded_days?: number[]
        preferred_days?: number[] | null
        auto_assign_days?: boolean
        enabled_planner_categories?: string[] | null
      } | null
      const historyExclusionDays = typedConfig?.history_exclusion_days ?? 7
      const cutoff = new Date()
      cutoff.setDate(cutoff.getDate() - historyExclusionDays)

      const { data: history, error: historyError } = await supabase
        .from("recipe_history")
        .select("recipe_uuid, date_made")
        .eq("user_id", user!.id)
        .gte("date_made", cutoff.toISOString())
        .order("date_made", { ascending: false })

      if (historyError) throw historyError

      const enabledCategories = typedConfig?.enabled_planner_categories
      let filteredSelection = selection

      // If enabled_planner_categories is set (not null), filter selection
      if (enabledCategories !== null && enabledCategories !== undefined) {
        const enabledSet = new Set(enabledCategories)
        filteredSelection = Object.fromEntries(
          Object.entries(selection).filter(([category]) => enabledSet.has(category))
        )
      }

      const result = generateMealPlan(
        recipesToGenerate,
        (history || []).flatMap((entry) => entry.recipe_uuid ? [{
          ...entry,
          recipe_id: entry.recipe_uuid,
        } as unknown as RecipeHistory] : []),
        filteredSelection,
        historyExclusionDays
      )

      // Combine preserved recipes with newly generated ones
      const allRecipeIds = [...preservedRecipeIds, ...result.recipes.map((r) => r.id)]

      // Auto-assign days if enabled
      let dayAssignments: Record<string, number> | null = existingDayAssignments
      if (typedConfig?.auto_assign_days) {
        dayAssignments = autoAssignDays(
          allRecipeIds,
          typedConfig.excluded_days || [],
          typedConfig.preferred_days || null,
          existingDayAssignments || {}
        )
      }

      // Use explicit update/insert pattern since unique index isn't auto-detected by upsert
      if (existingPlan) {
        // Update existing plan - preserve made_recipe_ids
        const { error: saveError } = await supabase
          .from("weekly_plans")
          .update({
            recipe_uuids: allRecipeIds,
            made_recipe_uuids: madeRecipeIds,
            day_assignment_recipe_uuids:
              toWeeklyPlanDayAssignmentsPayload(dayAssignments),
            scale: 1.0,
            generated_at: new Date().toISOString(),
          })
          .eq("user_id", user!.id)
          .eq("week_date", weekDate)
        if (saveError) throw saveError
      } else {
        // Insert new plan
        const { error: saveError } = await supabase.from("weekly_plans").insert({
          user_id: user!.id,
          week_date: weekDate,
          recipe_uuids: allRecipeIds,
          day_assignment_recipe_uuids:
            toWeeklyPlanDayAssignmentsPayload(dayAssignments),
          scale: 1.0,
          generated_at: new Date().toISOString(),
        })
        if (saveError) throw saveError
      }

      return { ...result, weekDate }
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: plannerKeys.week(ownerUserId, variables.weekDate) })
    },
  })
}

/**
 * Fetch current recipe ids for the signed-in user.
 * Used by planner flows that need to filter stale ids (e.g. loading templates).
 */
export function useFetchRecipeIds() {
  const { user } = useAuthContext()

  return useMutation({
    mutationFn: async () => {
      const supabase = getSupabase()
      const { data, error } = await supabase
        .from("recipes")
        .select("recipe_uuid")
        .eq("user_id", user!.id)

      if (error) throw error
      return ((data as { recipe_uuid: string }[] | null) || []).map((row) => row.recipe_uuid)
    },
  })
}

/**
 * Hook to swap a recipe in the meal plan
 * Updates cache immediately after successful swap for instant UI feedback
 */
export function useSwapRecipe() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useMutation({
    mutationFn: async ({ weekDate, oldRecipeId, category, excludeIds }: {
      weekDate: string; oldRecipeId: string; category: string; excludeIds: string[]
    }) => {
      const supabase = getSupabase()
      // Only id, category, and name are needed by getSwapRecipe for selection.
      // Full recipe data is re-fetched by useWeeklyPlanRecipes after invalidation.
      const { data: recipes, error: recipesError } = await supabase
        .from("recipes")
        .select("recipe_uuid, category, name")
        .eq("user_id", user!.id)
      if (recipesError) throw recipesError

      const newRecipe = getSwapRecipe(
        (recipes || []).map((recipe) => ({ ...recipe, id: recipe.recipe_uuid })) as unknown as Recipe[],
        category,
        excludeIds
      )
      if (!newRecipe) throw new Error(`No more ${category} recipes available`)

      const { data: plan, error: planError } = await supabase
        .from("weekly_plans")
        .select("recipe_uuids, day_assignment_recipe_uuids")
        .eq("user_id", user!.id)
        .eq("week_date", weekDate)
        .single()

      if (planError) throw planError

      const typedPlan = plan ? {
        recipe_ids: plan.recipe_uuids,
        day_assignments: plan.day_assignment_recipe_uuids as Record<string, number> | null,
      } : null
      const newRecipeIds = (typedPlan?.recipe_ids || []).map((id) => id === oldRecipeId ? newRecipe.id : id)
      const prevAssignments = typedPlan?.day_assignments || {}
      const dayIndex = prevAssignments[oldRecipeId]
      const { [oldRecipeId]: _removed, ...rest } = prevAssignments
      const newDayAssignments =
        dayIndex !== undefined ? { ...rest, [newRecipe.id]: dayIndex } : rest

      await persistWeeklyPlanDirect(user!.id, {
        weekDate,
        recipeIds: newRecipeIds,
        dayAssignments: Object.keys(newDayAssignments).length > 0 ? newDayAssignments : null,
      })

      return { newRecipe, oldRecipeId, weekDate }
    },

    onSuccess: (result, variables) => {
      const oldPlan = queryClient.getQueryData<WeeklyPlan>(plannerKeys.week(ownerUserId, variables.weekDate))
      if (!oldPlan) return
      const oldRecipeIds = oldPlan.recipe_ids
      const newRecipeIds = oldRecipeIds.map((id) =>
        id === variables.oldRecipeId ? result.newRecipe.id : id
      )
      const prevAssignments = oldPlan.day_assignments || {}
      const dayIndex = prevAssignments[variables.oldRecipeId]
      const { [variables.oldRecipeId]: _removed, ...rest } = prevAssignments
      const newDayAssignments =
        dayIndex !== undefined ? { ...rest, [result.newRecipe.id]: dayIndex } : rest

      // Update weekly plan cache so recipe_ids and day_assignments are new
      queryClient.setQueryData<WeeklyPlan>(plannerKeys.week(ownerUserId, variables.weekDate), {
        ...oldPlan,
        recipe_ids: newRecipeIds,
        day_assignments: Object.keys(newDayAssignments).length > 0 ? newDayAssignments : null,
      })

      // Optimistically set recipes cache for the NEW recipe_ids so useWeeklyPlanRecipes
      // has data immediately and the calendar does not unmount (enables flip animation)
      const previousRecipes = queryClient.getQueryData<Recipe[]>(recipeKeys.weekly(ownerUserId, oldRecipeIds))
      const newRecipes = previousRecipes
        ? previousRecipes.map((r) => (r.id === variables.oldRecipeId ? result.newRecipe : r))
        : [result.newRecipe]
      queryClient.setQueryData<Recipe[]>(recipeKeys.weekly(ownerUserId, newRecipeIds), newRecipes)

      // Then invalidate to ensure full consistency
      queryClient.invalidateQueries({ queryKey: plannerKeys.week(ownerUserId, variables.weekDate) })
      queryClient.invalidateQueries({ queryKey: recipeKeys.all(ownerUserId) })
    },
  })
}

/**
 * Hook to save weekly plan
 */
export function useSaveWeeklyPlan() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useMutation({
    mutationFn: async ({
      weekDate,
      recipeIds,
      scale,
      dayAssignments,
    }: {
      weekDate: string
      recipeIds: string[]
      scale?: number
      dayAssignments?: Record<string, number> | null
    }) => {
      await persistWeeklyPlanDirect(user!.id, {
        weekDate,
        recipeIds,
        dayAssignments,
        scale: scale || 1.0,
        refreshGeneratedAt: true,
      })

      return { weekDate, recipeIds }
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: plannerKeys.week(ownerUserId, variables.weekDate) })
    },
  })
}

/**
 * Hook to add a recipe to an existing (or new) weekly plan.
 * @param dayOfWeek - Optional 0–6 (0=Sunday): assign the new recipe to this day-of-week.
 * If omitted, the recipe is unassigned and placed by the unassigned-distribution logic.
 */
export function useAddRecipeToPlan() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useMutation({
    mutationFn: async ({ weekDate, recipeId, dayOfWeek }: { weekDate: string; recipeId: string; dayOfWeek?: number }) => {
      const existingPlan = await fetchExistingWeeklyPlan(user!.id, weekDate)
      const typedPlan = existingPlan
      const currentIds = typedPlan?.recipe_ids || []
      if (currentIds.includes(recipeId)) {
        throw new Error("Recipe is already in this week's meal plan")
      }

      const mergedDayAssignments = {
        ...(typedPlan?.day_assignments || {}),
        ...(dayOfWeek !== undefined ? { [recipeId]: dayOfWeek } : {}),
      }

      await persistWeeklyPlanDirect(user!.id, {
        weekDate,
        recipeIds: [...currentIds, recipeId],
        dayAssignments: Object.keys(mergedDayAssignments).length > 0 ? mergedDayAssignments : null,
        scale: existingPlan?.scale || 1.0,
        refreshGeneratedAt: true,
      })

      return { weekDate, recipeId }
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: plannerKeys.week(ownerUserId, variables.weekDate) })
    },
  })
}

/**
 * Hook to remove a recipe from the weekly plan
 * Implements optimistic updates for instant UI feedback
 */
export function useRemoveRecipeFromPlan() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useMutation({
    mutationFn: async ({ weekDate, recipeId }: { weekDate: string; recipeId: string }) => {
      const existingPlan = await fetchExistingWeeklyPlan(user!.id, weekDate)
      if (!existingPlan) {
        throw new Error(`Weekly plan not found for ${weekDate}`)
      }

      const typedPlan = existingPlan as {
        recipe_ids: string[]
        made_recipe_ids?: string[]
        day_assignments?: Record<string, number> | null
      }
      const nextDayAssignments = { ...(typedPlan.day_assignments || {}) }
      delete nextDayAssignments[recipeId]
      await persistWeeklyPlanDirect(user!.id, {
        weekDate,
        recipeIds: typedPlan.recipe_ids.filter((id) => id !== recipeId),
        madeRecipeIds: (typedPlan.made_recipe_ids || []).filter((id) => id !== recipeId),
        dayAssignments: Object.keys(nextDayAssignments).length > 0 ? nextDayAssignments : null,
        scale: existingPlan.scale ?? 1.0,
      })

      return { weekDate, recipeId }
    },

    // Optimistic update
    onMutate: async (variables) => {
      const { weekDate, recipeId } = variables

      // Cancel outgoing refetches
      await queryClient.cancelQueries({
        queryKey: plannerKeys.week(ownerUserId, weekDate),
      })

      // Snapshot previous value for rollback
      const previousPlan = queryClient.getQueryData<WeeklyPlan>(
        plannerKeys.week(ownerUserId, weekDate)
      )

      // Optimistically update cache
      queryClient.setQueryData<WeeklyPlan>(
        plannerKeys.week(ownerUserId, weekDate),
        (old) => {
          if (!old) return old
          return {
            ...old,
            recipe_ids: old.recipe_ids.filter((id) => id !== recipeId),
            // Also remove from made_recipe_ids if present
            made_recipe_ids: (old.made_recipe_ids || []).filter((id) => id !== recipeId),
            day_assignments: old.day_assignments
              ? (() => {
                  const nextDayAssignments = { ...old.day_assignments }
                  delete nextDayAssignments[recipeId]
                  return Object.keys(nextDayAssignments).length > 0 ? nextDayAssignments : null
                })()
              : null,
          }
        }
      )

      return { ownerUserId, previousPlan }
    },

    onError: (err, variables, context) => {
      // Rollback on error
      if (context?.previousPlan) {
        queryClient.setQueryData(
          plannerKeys.week(ownerUserId, variables.weekDate),
          context.previousPlan
        )
      }
    },

    onSettled: (_, __, variables) => {
      // Always refetch to ensure consistency
      queryClient.invalidateQueries({ queryKey: plannerKeys.week(ownerUserId, variables.weekDate) })
      queryClient.invalidateQueries({ queryKey: recipeKeys.all(ownerUserId) })
    },
  })
}

/**
 * Hook to mark a recipe as made (adds to history without requiring a week plan)
 * Implements optimistic updates for instant UI feedback
 */
export function useMarkRecipeAsMade() {
  const pending = useRef(new Map<string, string>())
  const active = useRef(new Set<string>())
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)
  const historyKey = historyKeys.list(ownerUserId)
  const historyStatsKey = historyKeys.stats(ownerUserId)

  return useMutation({
    mutationFn: async (recipeId: string) => {
      const supabase = getSupabase()
      if (!user) throw new Error("Sign in to record this meal.")
      const key = "rg-pending-cook:" + user.id + ":" + recipeId
      let saved = pending.current.get(key)
      try { saved ??= localStorage.getItem(key) ?? undefined } catch { /* Memory-only retry. */ }
      if (saved && !active.current.has(saved) && !window.confirm(
        "An earlier meal was not confirmed. Retry that same meal?"
      )) {
        if (!window.confirm("Record a separate meal now? The earlier meal may already be saved.")) {
          throw new Error("Earlier meal still unconfirmed.")
        }
        saved = undefined
      }
      const raw = saved ?? JSON.stringify({ id: crypto.randomUUID(), date: new Date().toISOString() })
      pending.current.set(key, raw)
      try { localStorage.setItem(key, raw) } catch { /* Memory-only retry. */ }
      const operation = JSON.parse(raw)
      active.current.add(raw)
      const { data, error } = await Promise.resolve(supabase.rpc("record_cook", {
        p_recipe: recipeId, p_operation: operation.id, p_date: operation.date,
      })).finally(() => active.current.delete(raw))
      const undone = error?.code === "RG001"
      if (!undone && (error || !Number.isSafeInteger(data) || !data)) {
        throw new Error("Could not confirm this meal. Retry Mark made to check the same entry.")
      }
      if (pending.current.get(key) === raw) pending.current.delete(key)
      try {
        if (localStorage.getItem(key) === raw) localStorage.removeItem(key)
      } catch { /* The confirmed journal event is authoritative. */ }
      if (undone || !data) throw new Error("This meal was already undone. Mark made again for a new meal.")
      return { recipeId, historyId: data }
    },
    // Optimistic update
    onMutate: async (recipeId) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: historyKey })

      // Snapshot previous value for rollback
      const previousHistory = queryClient.getQueryData<RecipeHistory[]>(historyKey)
      const previousStats = queryClient.getQueryData<RecipeHistoryStatsRow[]>(historyStatsKey)
      const dateMade = new Date().toISOString()

      // Optimistically update cache
      queryClient.setQueryData<RecipeHistory[]>(
        historyKey,
        (old) => {
          const existing = old || []
          return [
            { id: Date.now(), user_id: user?.id || "", recipe_id: recipeId, date_made: dateMade },
            ...existing
          ]
        }
      )

      queryClient.setQueryData<RecipeHistoryStatsRow[]>(
        historyStatsKey,
        applyMarkedHistoryStats(previousStats, recipeId, dateMade)
      )

      return { ownerUserId, previousHistory, previousStats }
    },
    onError: (err, recipeId, context) => {
      // Rollback on error
      if (context?.previousHistory !== undefined) {
        queryClient.setQueryData(historyKey, context.previousHistory)
      }
      if (context?.previousStats !== undefined) {
        queryClient.setQueryData(historyStatsKey, context.previousStats)
      }
    },
    onSettled: () => {
      // Always refetch to ensure consistency
      queryClient.invalidateQueries({ queryKey: historyKeys.all(ownerUserId) })
    },
  })
}

/**
 * Hook to remove a specific history entry, or the most recent one for a recipe
 * Implements optimistic updates for instant UI feedback
 */
export function useUnmarkRecipeAsMade() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)
  const historyKey = historyKeys.list(ownerUserId)
  const historyStatsKey = historyKeys.stats(ownerUserId)

  return useMutation({
    mutationFn: async (target: string | { recipeId: string; historyId: number }) => {
      const recipeId = typeof target === "string" ? target : target.recipeId
      const supabase = getSupabase()

      // Card Undo binds all attempts to the entry created by Mark made.
      if (typeof target !== "string") {
        const { error } = await supabase.from("recipe_history").delete()
          .eq("user_id", user!.id).eq("id", target.historyId)
        if (error) throw error
        return { recipeId }
      }

      // Get the most recent history entry for this recipe
      const { data: recentHistory, error: historyError } = await supabase
        .from("recipe_history")
        .select("id")
        .eq("user_id", user!.id)
        .eq("recipe_uuid", recipeId)
        .order("date_made", { ascending: false })
        .limit(1)
        .maybeSingle()

      if (historyError && historyError.code !== "PGRST116") throw historyError

      if (recentHistory) {
        const typedHistory = recentHistory as { id: number } | null
        if (typedHistory) {
          const { error: deleteError } = await supabase
            .from("recipe_history")
            .delete()
            .eq("user_id", user!.id)
            .eq("id", typedHistory.id)
          if (deleteError) throw deleteError
        }
      }

      return { recipeId }
    },
    // Optimistic update
    onMutate: async (target) => {
      const recipeId = typeof target === "string" ? target : target.recipeId
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: historyKey })

      // Snapshot previous value for rollback
      const previousHistory = queryClient.getQueryData<RecipeHistory[]>(historyKey)
      const previousStats = queryClient.getQueryData<RecipeHistoryStatsRow[]>(historyStatsKey)

      // Optimistically remove the target entry; legacy callers use the latest.
      let nextHistory: RecipeHistory[] | undefined
      queryClient.setQueryData<RecipeHistory[]>(
        historyKey,
        (old) => {
          const existing = old || []
          // History is sorted by date_made DESC for legacy recipe-only callers.
          const index = existing.findIndex(entry => typeof target === "string"
            ? entry.recipe_id === recipeId
            : entry.id === target.historyId)
          if (index !== -1) {
            nextHistory = [...existing.slice(0, index), ...existing.slice(index + 1)]
            return nextHistory
          }
          nextHistory = existing
          return existing
        }
      )

      queryClient.setQueryData<RecipeHistoryStatsRow[] | undefined>(
        historyStatsKey,
        applyUnmarkedHistoryStats(previousStats, nextHistory, recipeId)
      )

      return { ownerUserId, previousHistory, previousStats }
    },
    onError: (err, recipeId, context) => {
      // Rollback on error
      if (context?.previousHistory !== undefined) {
        queryClient.setQueryData(historyKey, context.previousHistory)
      }
      if (context?.previousStats !== undefined) {
        queryClient.setQueryData(historyStatsKey, context.previousStats)
      }
    },
    onSettled: () => {
      // Always refetch to ensure consistency
      queryClient.invalidateQueries({ queryKey: historyKeys.all(ownerUserId) })
    },
  })
}

/**
 * Hook to toggle recipe "made" status for a specific week
 * Implements optimistic updates for instant UI feedback
 */
export function useMarkRecipeMade() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useMutation({
    mutationFn: async ({ recipeId, weekDate, isMadeForWeek, dateMade }: {
      recipeId: string; weekDate: string; isMadeForWeek: boolean; dateMade?: string
    }) => {
      const supabase = getSupabase()
      const rpcClient = supabase as unknown as {
        rpc: (
          fn: "toggle_weekly_recipe_made",
          args: {
            p_recipe_uuid: string
            p_week_date: string
            p_made: boolean
            p_made_at: string | null
          }
        ) => Promise<{
          data: Array<{
            action: "marked" | "unmarked"
            recipe_uuid: string
            week_date: string
            made_recipe_uuids: string[]
            history_date_made: string | null
          }> | null
          error: { message: string } | null
        }>
      }

      const { data, error } = await rpcClient.rpc("toggle_weekly_recipe_made", {
        p_recipe_uuid: recipeId,
        p_week_date: weekDate,
        p_made: !isMadeForWeek,
        p_made_at: dateMade || null,
      })

      if (error) throw error

      const row = data?.[0]
      if (!row) throw new Error(`Failed to toggle recipe made state: ${recipeId}`)

      return {
        action: row.action,
        recipeId: row.recipe_uuid,
        weekDate: row.week_date,
        madeRecipeIds: row.made_recipe_uuids,
      }
    },

    // Optimistic update
    onMutate: async (variables) => {
      const { recipeId, weekDate, isMadeForWeek } = variables

      // Cancel outgoing refetches
      await queryClient.cancelQueries({
        queryKey: plannerKeys.week(ownerUserId, weekDate),
      })

      // Snapshot previous value for rollback
      const previousPlan = queryClient.getQueryData<WeeklyPlan>(
        plannerKeys.week(ownerUserId, weekDate)
      )

      // Optimistically update cache
      queryClient.setQueryData<WeeklyPlan>(
        plannerKeys.week(ownerUserId, weekDate),
        (old) => {
          if (!old) return old
          const newMadeIds = isMadeForWeek
            ? (old.made_recipe_ids || []).filter((id) => id !== recipeId)
            : [...(old.made_recipe_ids || []), recipeId]
          return { ...old, made_recipe_ids: newMadeIds }
        }
      )

      return { ownerUserId, previousPlan }
    },

    onError: (err, variables, context) => {
      // Rollback on error
      if (context?.previousPlan) {
        queryClient.setQueryData(
          plannerKeys.week(ownerUserId, variables.weekDate),
          context.previousPlan
        )
      }
    },

    onSettled: (_, __, variables) => {
      queryClient.invalidateQueries({ queryKey: historyKeys.all(ownerUserId) })
      queryClient.invalidateQueries({ queryKey: plannerKeys.week(ownerUserId, variables.weekDate) })
    },
  })
}

/**
 * Hook to save day assignments for recipes in a weekly plan
 * Implements optimistic updates for instant UI feedback
 */
export function useSaveDayAssignments() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useMutation({
    mutationFn: async ({ weekDate, dayAssignments }: { weekDate: string; dayAssignments: Record<string, number> }) => {
      await persistWeeklyPlanDirect(user!.id, {
        weekDate,
        dayAssignments,
      })

      return { weekDate, dayAssignments }
    },

    // Optimistic update
    onMutate: async (variables) => {
      const { weekDate, dayAssignments } = variables

      // Cancel outgoing refetches
      await queryClient.cancelQueries({
        queryKey: plannerKeys.week(ownerUserId, weekDate),
      })

      // Snapshot previous value for rollback
      const previousPlan = queryClient.getQueryData<WeeklyPlan>(
        plannerKeys.week(ownerUserId, weekDate)
      )

      // Optimistically update cache
      queryClient.setQueryData<WeeklyPlan>(
        plannerKeys.week(ownerUserId, weekDate),
        (old) => {
          if (!old) {
            // Create a new plan if none exists
            return {
              user_id: user?.id || "",
              week_date: weekDate,
              recipe_ids: [],
              made_recipe_ids: [],
              day_assignments: dayAssignments,
              scale: 1.0,
              generated_at: new Date().toISOString(),
            }
          }
          return { ...old, day_assignments: dayAssignments }
        }
      )

      return { ownerUserId, previousPlan }
    },

    onError: (err, variables, context) => {
      // Rollback on error
      if (context?.previousPlan) {
        queryClient.setQueryData(
          plannerKeys.week(ownerUserId, variables.weekDate),
          context.previousPlan
        )
      }
    },

    onSettled: (_, __, variables) => {
      // Always refetch to ensure consistency
      queryClient.invalidateQueries({ queryKey: plannerKeys.week(ownerUserId, variables.weekDate) })
    },
  })
}

/**
 * Format a Date as local calendar date YYYY-MM-DD (avoids UTC shift from toISOString).
 */
function toLocalDateString(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

/**
 * Get the week-start date (YYYY-MM-DD) for the week containing the given date,
 * using the client's local calendar. weekStartDay: 0 = Sunday, 1 = Monday, etc.
 */
export function getWeekStartDate(date: Date, weekStartDay: number = 1): string {
  const d = new Date(date)
  const day = d.getDay()
  const diff = (day < weekStartDay ? 7 : 0) + day - weekStartDay
  d.setDate(d.getDate() - diff)
  d.setHours(0, 0, 0, 0)
  return toLocalDateString(d)
}

export function navigateWeek(currentWeekDate: string, direction: "prev" | "next"): string {
  const [y, m, day] = currentWeekDate.split("-").map(Number)
  const date = new Date(y, m - 1, day)
  date.setDate(date.getDate() + (direction === "next" ? 7 : -7))
  return toLocalDateString(date)
}
