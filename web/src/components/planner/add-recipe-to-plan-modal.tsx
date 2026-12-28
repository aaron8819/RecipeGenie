"use client"

import { getAuthoredYieldText } from "@/lib/recipe-quantity"
import { useState, useMemo } from "react"
import { mealSignals, suggestMeals } from "@/lib/meal-suggestions"
import { MealRecommendation } from "./meal-recommendation"
import { Search } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useRecipes, useCategories } from "@/hooks/use-recipes"
import { useAddRecipeToPlan, useWeeklyPlan } from "@/hooks/use-planner"
import { getWeekDays, scheduleDayLabel } from "./meal-planner.utils"
import { useAsyncSubmit } from "@/hooks/use-async-submit"
import type { Recipe } from "@/types/database"
import { cn, getErrorMessage } from "@/lib/utils"
import { getTagClassName } from "@/lib/tag-colors"

interface AddRecipeToPlanModalProps {
  recent?: ReadonlyMap<string, string>
  open: boolean
  onOpenChange: (open: boolean) => void
  weekDate: string
  /** When adding from a specific day's "Add Meal", pass that day index (0–6, relative to week start). */
  targetDayIndex?: number | null
  /** Week start day (0=Sunday, 1=Monday, etc.) for converting to day-of-week. */
  weekStartDay?: number
  onCloseAutoFocus?: (event: Event) => void
  onAdded?: () => void
}

export function AddRecipeToPlanModal(props: AddRecipeToPlanModalProps) {
  return props.open ? <OpenAddRecipeToPlanModal key={props.weekDate} {...props} /> : null
}

function OpenAddRecipeToPlanModal({
  recent,
  open,
  onOpenChange,
  weekDate,
  targetDayIndex = null,
  weekStartDay = 1,
  onCloseAutoFocus,
  onAdded,
}: AddRecipeToPlanModalProps) {
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState<string | null>(null)
  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null)
  const [dayChoice, setDayChoice] = useState<number | null>(null)

  const { data: recipes } = useRecipes({
    search: search || null,
    category,
  })
  const { data: categories } = useCategories()
  const addToPlan = useAddRecipeToPlan()
  const { data: plan, isSuccess: planReady } = useWeeklyPlan(weekDate)
  const suggestions = useMemo(() => {
    const planned = new Set(plan?.recipe_ids)
    return suggestMeals(recipes ?? [], recent, planned)
  }, [recipes, recent, plan])
  const days = weekDate ? getWeekDays(weekDate) : []
  const assignedDays = plan?.recipe_ids.map(id => plan.day_assignments?.[id]) ?? []
  const selectedIndex = dayChoice ?? targetDayIndex
  const selectedDate = selectedIndex != null ? days[selectedIndex]?.date : undefined
  const formatDate = (date: Date) => date.toLocaleDateString('en-US', {
    weekday: 'long', month: 'short', day: 'numeric', year: 'numeric',
  })
  const {
    clearError: clearSubmissionError,
    error: submissionError,
    isSubmitting,
    reset: resetSubmissionState,
    run,
  } = useAsyncSubmit({
    getErrorMessage: (error) => getErrorMessage(error, "Failed to add recipe to this plan"),
  })

  // Reset state when modal opens
  const handleOpenChange = (open: boolean) => {
    if (!open) {
      setSearch("")
      setCategory(null)
      setSelectedRecipeId(null)
      setDayChoice(null)
      resetSubmissionState()
    }
    onOpenChange(open)
  }

  const handleAddToPlan = async (recipeId: string) => {
    if (!recipeId || !weekDate || isSubmitting) return

    await run(async () => {
      await addToPlan.mutateAsync({
        weekDate,
        recipeId,
        dayOfWeek: selectedDate && selectedIndex != null ? (weekStartDay + selectedIndex) % 7 : undefined,
      })
      onAdded?.()
      handleOpenChange(false)
    })
  }

  const selectedRecipe = useMemo(() => {
    return recipes?.find(r => r.id === selectedRecipeId)
  }, [recipes, selectedRecipeId])

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl max-h-[90dvh] flex flex-col overflow-y-auto bg-shell p-4 sm:p-8" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader className="shrink-0 pr-10">
          <DialogTitle className="font-display text-2xl font-medium">
            Add meal
          </DialogTitle>
          <DialogDescription>
            {selectedDate ? `Choose a recipe for ${formatDate(selectedDate)}.` :
              `Choose a recipe for the week of ${days[0] ? formatDate(days[0].date) : weekDate}.`}
          </DialogDescription>
        </DialogHeader>

        <label className="flex shrink-0 items-center gap-3 text-sm">
          <span>Schedule</span>
          <select
            className="h-11 min-w-0 flex-1 rounded-xl border border-border-warm bg-card px-3 text-foreground focus-visible:outline-primary"
            aria-label="Schedule meal"
            value={selectedIndex ?? -1}
            disabled={isSubmitting}
            onChange={event => {
              setDayChoice(Number(event.target.value))
              clearSubmissionError()
            }}
          >
            <option value={-1}>Choose day later</option>
            {days.map(({ date }, index) => (
              <option key={date.getDay()} value={index}>{scheduleDayLabel(date, assignedDays)}</option>
            ))}
          </select>
        </label>

        {/* Search and Filter */}
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search recipes..."
              aria-label="Search recipes to add"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setSelectedRecipeId(null)
                if (submissionError) clearSubmissionError()
              }}
              className="h-11 pl-9"
            />
          </div>
          <Select
            value={category || "all"}
            onValueChange={(v) => {
              setCategory(v === "all" ? null : v)
              setSelectedRecipeId(null)
              if (submissionError) clearSubmissionError()
            }}
          >
            <SelectTrigger className="h-11 w-full sm:w-[160px]" aria-label="Filter recipes by category">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {categories?.map((cat: string) => (
                <SelectItem key={cat} value={cat} className="capitalize">
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {planReady && <MealRecommendation
          key={JSON.stringify([search, category, selectedIndex])}
          choices={suggestions.filter(r => !plan?.recipe_ids.includes(r.id))}
          week={weekDate} dayIndex={selectedIndex ?? -1} recent={recent}
          pending={isSubmitting || addToPlan.isPending}
          add={id => void handleAddToPlan(id)}
        />}

        {/* Recipe List */}
        <div className="flex-1 overflow-y-auto min-h-24 max-h-[400px] border rounded-lg" data-testid="add-meal-results">
          {!recipes || recipes.length === 0 ? (
            <p className="text-muted-foreground text-center py-8 text-sm">
              {search || category ? "No recipes match your search." : "No recipes available."}
            </p>
          ) : (
            <ul className="divide-y">
              {(search ? recipes : suggestions).map((recipe) => {
                const plannedDay = days.find(day => day.date.getDay() === plan?.day_assignments?.[recipe.id])
                return (
                  <li key={recipe.id}>
                    <button
                      type="button"
                      aria-pressed={selectedRecipeId === recipe.id}
                      onClick={() => {
                        setSelectedRecipeId(recipe.id)
                        if (submissionError) clearSubmissionError()
                      }}
                      className={cn(
                        "w-full px-4 py-3 text-left transition-colors hover:bg-primary/5",
                        selectedRecipeId === recipe.id && "bg-primary/10"
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <div className="min-w-0 flex-1 break-words">
                          <div className="font-medium">{recipe.name}</div>
                          {plan?.recipe_ids.includes(recipe.id) && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              Already planned this week
                              {plannedDay && ` · ${plannedDay.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`}
                            </p>
                          )}
                          <div className="flex items-center gap-2 mt-1">
                            <span className={cn("capitalize text-xs", getTagClassName(recipe.category, true))}>
                              {recipe.category}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {getAuthoredYieldText(recipe.yield_metadata, recipe.servings)}
                              {mealSignals(recipe, recent) && " · " + mealSignals(recipe, recent)}
                            </span>
                          </div>
                        </div>
                        <div
                          className={cn(
                            "ml-3 w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center",
                            selectedRecipeId === recipe.id
                              ? "border-primary bg-primary"
                              : "border-muted-foreground/30"
                          )}
                        >
                          {selectedRecipeId === recipe.id && (
                            <div className="w-2 h-2 rounded-full bg-white" />
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {submissionError ? (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {submissionError}
          </p>
        ) : null}

        <DialogFooter className="shrink-0 flex-row justify-end gap-2">
          <Button className="h-11" variant="outline" onClick={() => handleOpenChange(false)}>
            Cancel
          </Button>
          <Button
            className="h-11"
            onClick={() => selectedRecipe && void handleAddToPlan(selectedRecipe.id)}
            disabled={!selectedRecipe || addToPlan.isPending || isSubmitting}
          >
            {addToPlan.isPending || isSubmitting ? "Adding..." : "Add to plan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
