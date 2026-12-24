"use client"

import { searchRecipes } from "@/lib/recipe-search"
import { useMemo } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import type { Recipe, RecipeInsert, RecipeUpdate } from "@/types/database"
import { useAuthContext } from "@/lib/auth-context"
import { useCategories, useUpdateUserConfig } from "@/hooks/shared/user-config"
import { getSupabase } from "@/lib/supabase/client"
import { executeShoppingCommand } from "@/lib/shopping-command-client"
import {
  createRecipeUuid,
  mapRecipeRow,
  mapRecipeRows,
  recipeUuidWrite,
  type RecipeRow,
} from "@/lib/recipe-identity"
import {
  configurationKeys,
  plannerKeys,
  principalId,
  recipeKeys,
  shoppingKeys,
  templateKeys,
} from "@/lib/query-keys"
import {
  normalizeRecipeNotes,
  validateRecipeStructure,
} from "@/lib/recipe-structure"

export { useCategories } from "@/hooks/shared/user-config"

const RECIPE_SELECT = [
  "id",
  "recipe_uuid",
  "user_id",
  "name",
  "category",
  "servings",
  "yield_metadata",
  "favorite",
  "tags",
  "ingredient_sections",
  "instruction_sections",
  "notes",
  "image_url",
  "prep_time_minutes",
  "cook_time_minutes",
  "total_time_minutes",
  "created_at",
  "updated_at",
].join(",")

function buildRecipesKey(userId: string, options?: {
  category?: string | null
  favoritesOnly?: boolean
  tags?: string[]
  limit?: number
}) {
  const normalizedTags = options?.tags ? [...options.tags].sort() : []
  return recipeKeys.list(userId, {
      category: options?.category ?? null,
      search: null,
      favoritesOnly: options?.favoritesOnly ?? false,
      tags: normalizedTags,
      limit: options?.limit ?? null,
  })
}

export function normalizeRecipeUpdates(updates: RecipeUpdate): RecipeUpdate {
  if (
    updates.ingredient_sections !== undefined ||
    updates.instruction_sections !== undefined
  ) {
    const validation = validateRecipeStructure({
      ingredientSections: updates.ingredient_sections ?? [],
      instructionSections: updates.instruction_sections ?? [],
    })
    if (!validation.valid) {
      throw new Error("Recipe sections are invalid")
    }
  }
  return {
    ...updates,
    ...(updates.tags !== undefined ? { tags: updates.tags ?? [] } : {}),
    ...(updates.notes !== undefined ? { notes: normalizeRecipeNotes(updates.notes) } : {}),
  }
}

/**
 * Helper to safely update recipe queries that may be arrays or single recipes
 */
function updateRecipeQuery(
  old: Recipe[] | Recipe | null | undefined,
  updater: (recipe: Recipe) => Recipe
): Recipe[] | Recipe | null | undefined {
  if (Array.isArray(old)) {
    return old.map(updater)
  }
  if (old && typeof old === 'object' && 'id' in old) {
    return updater(old as Recipe)
  }
  return old
}

function findRecipeInCache(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string,
  id: string
): Recipe | undefined {
  const queries = queryClient.getQueriesData<Recipe[] | Recipe | null>({
    queryKey: recipeKeys.all(userId),
  })

  for (const [, data] of queries) {
    if (Array.isArray(data)) {
      const match = data.find((recipe) => recipe.id === id)
      if (match) return match
    } else if (data && typeof data === "object" && "id" in data) {
      const recipe = data as Recipe
      if (recipe.id === id) return recipe
    }
  }

  return undefined
}

// Keep partial rows out of the full recipe cache used to hydrate the editor.
export function useCookbookCards() {
  const { user, loading } = useAuthContext()
  return useQuery({
    queryKey: recipeKeys.cards(principalId(user?.id)),
    enabled: !loading && !!user,
    staleTime: 0,
    queryFn: async () => {
      const cards: Pick<Recipe, "id" | "name" | "image_url" | "category" | "total_time_minutes" | "favorite">[] = []
      const supabase = getSupabase()
      const pageSize = 500
      while (true) {
        const { data, error } = await supabase.from("recipes")
          .select("recipe_uuid,name,image_url,category,total_time_minutes,favorite")
          .order("name").order("recipe_uuid")
          .range(cards.length, cards.length + pageSize - 1)
        if (error) throw error
        for (const { recipe_uuid, ...card } of data) cards.push({ ...card, id: recipe_uuid })
        if (data.length < pageSize) return cards
      }
    },
  })
}

export function useRecipes(options?: {
  category?: string | null
  search?: string | null
  favoritesOnly?: boolean
  tags?: string[]
  limit?: number
}) {
  const { user, loading } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useQuery({
    queryKey: buildRecipesKey(ownerUserId, options?.search ? { ...options, limit: undefined } : options),
    select: (rows) => {
      const matches = searchRecipes(rows, options?.search)
      return options?.limit === undefined ? matches : matches.slice(0, options.limit)
    },
    queryFn: async () => {
      if (!user) return []
      const supabase = getSupabase()
      const rows: Recipe[] = []
      const tags = options?.tags
      const limit = options?.search ? undefined : options?.limit
      const pageSize = 500
      while (limit === undefined || rows.length < limit) {
        // The tags RPC uses array overlap (any selected tag).
        let query = tags?.length
          ? supabase.rpc("filter_recipes_by_tags", { p_tags: tags })
          : supabase.from("recipes").select(RECIPE_SELECT)
        if (options?.category) query = query.eq("category", options.category)
        if (options?.favoritesOnly) query = query.eq("favorite", true)
        const size = limit === undefined ? pageSize : Math.min(pageSize, limit - rows.length)
        const { data, error } = await query
          .order("name").order("recipe_uuid")
          .range(rows.length, rows.length + size - 1)
        if (error) throw error
        const page = mapRecipeRows(data as unknown as RecipeRow[] | null)
        rows.push(...page)
        if (page.length < size) break
      }
      return rows
    },
    staleTime: 30 * 1000, // Consider data fresh for 30 seconds
    enabled: !loading && !!user,
  })
}

/**
 * Hook to fetch a single recipe by ID
 */
export function useRecipe(id: string | null) {
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)
  const queryClient = useQueryClient()

  return useQuery({
    queryKey: recipeKeys.detail(ownerUserId, id),
    queryFn: async () => {
      if (!id || !user) return null

      const supabase = getSupabase()
      const { data, error } = await supabase
        .from("recipes")
        .select(RECIPE_SELECT)
        .eq("recipe_uuid", id)
        .eq("user_id", user!.id)
        .single()

      if (error) throw error
      return mapRecipeRow(data as unknown as RecipeRow)
    },
    initialData: id ? findRecipeInCache(queryClient, ownerUserId, id) : undefined,
    enabled: !!id && !!user,
    staleTime: 30 * 1000,
  })
}

/**
 * Hook to create a new recipe
 * Implements optimistic updates for instant UI feedback
 */
export function useCreateRecipe() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)
  const recipesKey = recipeKeys.all(ownerUserId)

  return useMutation({
    mutationFn: async (recipe: Omit<RecipeInsert, "id" | "user_id"> & { recipeUuid?: string }) => {
      const recipeUuid = recipe.recipeUuid || createRecipeUuid()
      const { recipeUuid: _recipeUuid, ...values } = recipe

      const supabase = getSupabase()
      const recipeInsert = supabase.from("recipes") as unknown as {
        insert: (values: Omit<RecipeInsert, "id" | "user_id"> & { id: string; recipe_uuid: string; user_id: string }) => {
          select: (columns?: string) => {
            single: () => Promise<{
              data: RecipeRow | null
              error: { code?: string; message: string } | null
            }>
          }
        }
      }
      const { data, error } = await recipeInsert
        .insert({ ...values, ...recipeUuidWrite(recipeUuid), user_id: user!.id })
        .select(RECIPE_SELECT)
        .single()

      if (error?.code === "23505") {
        // A retry after a lost successful response reuses the mutation UUID.
        // Reconcile that owned row instead of duplicating or changing identity.
        const { data: existing, error: readError } = await supabase
          .from("recipes")
          .select(RECIPE_SELECT)
          .eq("recipe_uuid", recipeUuid)
          .eq("user_id", user!.id)
          .single()
        if (!readError && existing) {
          return mapRecipeRow(existing as unknown as RecipeRow)
        }
      }
      if (error) throw error
      return mapRecipeRow(data as RecipeRow)
    },
    // Optimistic update
    onMutate: async (recipe) => {
      recipe.recipeUuid ||= createRecipeUuid()
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: recipesKey })

      // Snapshot previous values for rollback
      const previousQueries = queryClient.getQueriesData<Recipe[]>({ queryKey: recipesKey })

      // Create optimistic recipe
      const id = recipe.recipeUuid
      const now = new Date().toISOString()
      const optimisticRecipe: Recipe = {
        id,
        legacyId: id,
        user_id: user?.id || "",
        name: recipe.name,
        category: recipe.category,
        servings: recipe.servings ?? 4,
        yield_metadata: recipe.yield_metadata ?? null,
        prep_time_minutes: recipe.prep_time_minutes ?? null,
        cook_time_minutes: recipe.cook_time_minutes ?? null,
        total_time_minutes: recipe.total_time_minutes ?? null,
        favorite: recipe.favorite ?? false,
        tags: recipe.tags ?? [],
        ingredientSections: recipe.ingredient_sections ?? [],
        instructionSections: recipe.instruction_sections ?? [],
        notes: normalizeRecipeNotes(recipe.notes),
        image_url: recipe.image_url ?? null,
        created_at: now,
        updated_at: now,
      }

      // Optimistically add to all recipe queries
      queryClient.setQueriesData<Recipe[] | Recipe | null>(
        { queryKey: recipesKey },
        (old) => {
          if (Array.isArray(old)) {
            return [...old, optimisticRecipe].sort((a, b) => {
              const nameA = a.name || ""
              const nameB = b.name || ""
              return nameA.localeCompare(nameB)
            })
          }
          // For single recipe queries, don't modify them
          return old
        }
      )

      return { ownerUserId, previousQueries }
    },
    onError: (err, variables, context) => {
      // Rollback on error
      if (context?.previousQueries) {
        context.previousQueries.forEach(([queryKey, data]) => {
          queryClient.setQueryData(queryKey, data)
        })
      }
    },
    onSuccess: (newRecipe) => {
      // Update with server response (replace optimistic with real data)
      queryClient.setQueriesData<Recipe[] | Recipe | null>(
        { queryKey: recipesKey },
        (old) => {
          if (Array.isArray(old)) {
            // Replace optimistic recipe with server response
            const filtered = old.filter((r) => r.id !== newRecipe.id)
            return [...filtered, newRecipe].sort((a, b) => {
              const nameA = a.name || ""
              const nameB = b.name || ""
              return nameA.localeCompare(nameB)
            })
          }
          // For single recipe queries, update if it matches
          if (old && typeof old === 'object' && 'id' in old && (old as Recipe).id === newRecipe.id) {
            return newRecipe
          }
          return old
        }
      )
      // Invalidate tags queries to refresh tag lists
      queryClient.invalidateQueries({ queryKey: recipesKey })
    },
    onSettled: () => {
      // Always refetch to ensure consistency
      queryClient.invalidateQueries({ queryKey: recipesKey })
    },
  })
}

/**
 * Hook to update an existing recipe
 * Implements optimistic updates for instant UI feedback
 */
export function useUpdateRecipe() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)
  const recipesKey = recipeKeys.all(ownerUserId)

  return useMutation({
    mutationFn: async ({ id, updates, expectedUpdatedAt }: {
      id: string
      updates: RecipeUpdate
      expectedUpdatedAt: string | null
    }) => {
      if (!user || expectedUpdatedAt === undefined) throw new Error("Missing recipe version")
      const update = getSupabase().from("recipes")
        .update(normalizeRecipeUpdates(updates))
        .eq("recipe_uuid", id)
        .eq("user_id", user.id)
      const guarded = expectedUpdatedAt === null
        ? update.is("updated_at", null)
        : update.eq("updated_at", expectedUpdatedAt)
      const { data, error } = await guarded.select(RECIPE_SELECT).maybeSingle()
      if (error) throw error
      if (!data) throw new Error("RECIPE_EDIT_CONFLICT")
      return mapRecipeRow(data as unknown as RecipeRow)
    },
    // Optimistic update
    onMutate: async ({ id, updates }) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: recipesKey })

      // Snapshot previous values for rollback
      const previousQueries = queryClient.getQueriesData<Recipe[]>({ queryKey: recipesKey })

      const normalizedUpdates = normalizeRecipeUpdates(updates)

      // Optimistically update all recipe queries
      queryClient.setQueriesData<Recipe[] | Recipe | null>(
        { queryKey: recipesKey },
        (old) => updateRecipeQuery(
          old as Recipe[] | Recipe | null | undefined,
          (r) => r.id === id 
            ? { ...r, ...normalizedUpdates, updated_at: new Date().toISOString() }
            : r
        )
      )

      return { ownerUserId, previousQueries }
    },
    onError: (err, variables, context) => {
      // Rollback on error
      if (context?.previousQueries) {
        context.previousQueries.forEach(([queryKey, data]) => {
          queryClient.setQueryData(queryKey, data)
        })
      }
    },
    onSuccess: (updated) => {
      // Update with server response
      queryClient.setQueriesData<Recipe[] | Recipe | null>(
        { queryKey: recipesKey },
        (old) => updateRecipeQuery(
          old as Recipe[] | Recipe | null | undefined,
          (r) => r.id === updated.id ? updated : r
        )
      )
      // Invalidate tags queries to refresh tag lists
      queryClient.invalidateQueries({ queryKey: recipesKey })
    },
    onSettled: () => {
      // Always refetch to ensure consistency
      queryClient.invalidateQueries({ queryKey: recipesKey })
    },
  })
}

/**
 * Hook to delete a recipe
 * Implements optimistic updates for instant UI feedback
 */
export function useDeleteRecipe() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)
  const recipesKey = recipeKeys.all(ownerUserId)

  return useMutation({
    mutationFn: async (id: string) => {
      await executeShoppingCommand(user!.id, { protocol: 1, observedRevision: 0, mutation: { type: 'deleteRecipe', recipeId: id } })
      return id
    },
    // Optimistic update
    onMutate: async (id) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: recipesKey })

      // Snapshot previous values for rollback
      const previousQueries = queryClient.getQueriesData<Recipe[]>({ queryKey: recipesKey })

      // Optimistically remove from all recipe queries
      queryClient.setQueriesData<Recipe[] | Recipe | null>(
        { queryKey: recipesKey },
        (old) => {
          if (Array.isArray(old)) {
            return old.filter((r) => r.id !== id)
          }
          // For single recipe queries, if it matches the ID, return null
          if (old && typeof old === 'object' && 'id' in old && (old as Recipe).id === id) {
            return null
          }
          return old
        }
      )

      return { ownerUserId, previousQueries }
    },
    onError: (err, id, context) => {
      // Rollback on error
      if (context?.previousQueries) {
        context.previousQueries.forEach(([queryKey, data]) => {
          queryClient.setQueryData(queryKey, data)
        })
      }
    },
    onSuccess: (deletedId) => {
      // Invalidate tags queries to refresh tag lists
      queryClient.invalidateQueries({ queryKey: recipesKey })
      queryClient.invalidateQueries({ queryKey: plannerKeys.all(ownerUserId) })
      queryClient.invalidateQueries({ queryKey: templateKeys.all(ownerUserId) })
      queryClient.invalidateQueries({ queryKey: shoppingKeys.all(ownerUserId) })
    },
    onSettled: () => {
      // Always refetch to ensure consistency
      queryClient.invalidateQueries({ queryKey: recipesKey })
    },
  })
}

/**
 * Hook to toggle favorite status
 * Implements optimistic updates for instant UI feedback
 */
export function useToggleFavorite() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)
  const recipesKey = recipeKeys.all(ownerUserId)

  return useMutation({
    mutationFn: async ({ id, favorite }: { id: string; favorite: boolean }) => {
      const supabase = getSupabase()
      const recipeFavoriteUpdate = supabase.from("recipes") as unknown as {
        update: (values: { favorite: boolean }) => {
          eq: (column: string, value: string) => {
            eq: (column: string, value: string) => {
              select: () => {
                single: () => Promise<{ data: RecipeRow | null; error: { message: string } | null }>
              }
            }
          }
        }
      }
      const { data, error } = await recipeFavoriteUpdate
        .update({ favorite: !favorite })
        .eq("recipe_uuid", id)
        .eq("user_id", user!.id)
        .select()
        .single()

      if (error) throw error
      return mapRecipeRow(data as RecipeRow)
    },
    // Optimistic update
    onMutate: async ({ id, favorite }) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: recipesKey })

      // Snapshot previous values for rollback
      const previousQueries = queryClient.getQueriesData<Recipe[]>({ queryKey: recipesKey })

      // Optimistically update all recipe queries
      queryClient.setQueriesData<Recipe[] | Recipe | null>(
        { queryKey: recipesKey },
        (old) => updateRecipeQuery(
          old as Recipe[] | Recipe | null | undefined,
          (r) => r.id === id ? { ...r, favorite: !favorite } : r
        )
      )

      return { ownerUserId, previousQueries }
    },
    onError: (err, variables, context) => {
      // Rollback on error
      if (context?.previousQueries) {
        context.previousQueries.forEach(([queryKey, data]) => {
          queryClient.setQueryData(queryKey, data)
        })
      }
    },
    onSuccess: (updated) => {
      // Update with server response
      queryClient.setQueriesData<Recipe[] | Recipe | null>(
        { queryKey: recipesKey },
        (old) => updateRecipeQuery(
          old as Recipe[] | Recipe | null | undefined,
          (r) => r.id === updated.id ? updated : r
        )
      )
    },
    onSettled: () => {
      // Always refetch to ensure consistency
      queryClient.invalidateQueries({ queryKey: recipesKey })
    },
  })
}

/**
 * Derives all unique tags from the recipes cache — no extra DB query.
 */
export function useAllTags() {
  const { data: recipes } = useRecipes()
  const data = useMemo(() => {
    const allTags = new Set<string>()
    ;(recipes || []).forEach((recipe) => {
      if (recipe.tags && Array.isArray(recipe.tags)) {
        recipe.tags.forEach((tag) => allTags.add(tag))
      }
    })
    return Array.from(allTags).sort()
  }, [recipes])
  return { data }
}

/**
 * Derives tags with usage counts from the recipes cache — no extra DB query.
 */
export function useTagsWithCounts() {
  const { data: recipes } = useRecipes()
  const data = useMemo(() => {
    const tagCounts = new Map<string, number>()
    ;(recipes || []).forEach((recipe) => {
      if (recipe.tags && Array.isArray(recipe.tags)) {
        recipe.tags.forEach((tag) => {
          tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)
        })
      }
    })
    return Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
  }, [recipes])
  return { data }
}

/**
 * Hook to update recipe categories
 */
export function useUpdateCategories() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)
  const updateConfig = useUpdateUserConfig()

  return useMutation({
    mutationFn: async (categories: string[]) => {
      // Validate: no empty or duplicate categories
      const trimmed = categories.map((c) => c.trim()).filter((c) => c.length > 0)
      const unique = Array.from(new Set(trimmed.map((c) => c.toLowerCase())))
      if (trimmed.length !== unique.length) {
        throw new Error("Duplicate category names are not allowed")
      }

      // Use the updateConfig mutation
      await updateConfig.mutateAsync({ categories: trimmed })
      return trimmed
    },
    onSuccess: () => {
      // Invalidate categories query
      queryClient.invalidateQueries({ queryKey: configurationKeys.categories(ownerUserId) })
      // Also invalidate config query
      queryClient.invalidateQueries({ queryKey: configurationKeys.all(ownerUserId) })
    },
  })
}

/**
 * Hook to bulk update recipe categories (for reassignment)
 */
export function useBulkUpdateRecipeCategories() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const ownerUserId = principalId(user?.id)

  return useMutation({
    mutationFn: async ({
      oldCategory,
      newCategory,
    }: {
      oldCategory: string
      newCategory: string
    }) => {
      const supabase = getSupabase()
      const recipeCategoryUpdate = supabase.from("recipes") as unknown as {
        update: (values: { category: string }) => {
          eq: (column: string, value: string) => {
            eq: (column: string, value: string) => {
              select: (columns: string) => Promise<{ data: Array<{ id: string }> | null; error: { message: string } | null }>
            }
          }
        }
      }
      const { data, error } = await recipeCategoryUpdate
        .update({ category: newCategory })
        .eq("user_id", user!.id)
        .eq("category", oldCategory)
        .select("id")

      if (error) throw error
      return data?.length || 0
    },
    onSuccess: () => {
      // Invalidate all recipe queries
      queryClient.invalidateQueries({ queryKey: recipeKeys.all(ownerUserId) })
    },
  })
}

/**
 * Hook to rename a tag across all recipes
 */
export function useRenameTag() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const recipesKey = recipeKeys.all(principalId(user?.id))

  return useMutation({
    mutationFn: async ({ oldTag, newTag }: { oldTag: string; newTag: string }) => {
      const supabase = getSupabase()
      const { error } = await supabase.rpc("rename_tag", {
        p_old_tag: oldTag,
        p_new_tag: newTag,
      })
      if (error) throw error
    },
    onSuccess: () => {
      // Invalidate all recipe queries and tag queries
      queryClient.invalidateQueries({ queryKey: recipesKey })
    },
  })
}

/**
 * Hook to merge multiple tags into one
 */
export function useMergeTags() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const recipesKey = recipeKeys.all(principalId(user?.id))

  return useMutation({
    mutationFn: async ({ sourceTags, targetTag }: { sourceTags: string[]; targetTag: string }) => {
      const supabase = getSupabase()
      // One RPC call per source tag (O(S) requests instead of O(S*N))
      const results = await Promise.all(
        sourceTags.map((sourceTag) =>
          supabase.rpc("merge_tags", {
            p_source_tag: sourceTag,
            p_target_tag: targetTag,
          })
        )
      )
      const errors = results.filter((r) => r.error)
      if (errors.length > 0) throw errors[0].error
    },
    onSuccess: () => {
      // Invalidate all recipe queries and tag queries
      queryClient.invalidateQueries({ queryKey: recipesKey })
    },
  })
}

/**
 * Hook to delete a tag from all recipes
 */
export function useDeleteTag() {
  const queryClient = useQueryClient()
  const { user } = useAuthContext()
  const recipesKey = recipeKeys.all(principalId(user?.id))

  return useMutation({
    mutationFn: async (tag: string) => {
      const supabase = getSupabase()
      const { error } = await supabase.rpc("delete_tag", {
        p_tag: tag,
      })
      if (error) throw error
    },
    onSuccess: () => {
      // Invalidate all recipe queries and tag queries
      queryClient.invalidateQueries({ queryKey: recipesKey })
    },
  })
}
