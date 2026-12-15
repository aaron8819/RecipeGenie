"use client"

import { parseLocalDate } from "@/lib/planner-utils"
import { useState, useEffect } from "react"
import { CalendarPlus, ChevronLeft, ChevronRight } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import {
  useAddRecipeToPlan,
  useUserConfig,
  getWeekStartDate,
  navigateWeek,
} from "@/hooks/use-planner"
import { useRecipe } from "@/hooks/use-recipes"
import { useAsyncSubmit } from "@/hooks/use-async-submit"
import { cn } from "@/lib/utils"

interface AddToPlanDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  recipeId: string | null
}

type WeekOption = "this" | "next" | "custom"

export function AddToPlanDialog({
  open,
  onOpenChange,
  recipeId,
}: AddToPlanDialogProps) {
  const { data: config } = useUserConfig()
  const addToPlan = useAddRecipeToPlan()
  const { data: recipe } = useRecipe(open ? recipeId : null)

  const [selectedOption, setSelectedOption] = useState<WeekOption>("this")
  const [customWeekDate, setCustomWeekDate] = useState<string>("")
  const {
    clearError,
    error,
    isSubmitting,
    reset,
    run,
  } = useAsyncSubmit({
    getErrorMessage: (submitError) =>
      submitError instanceof Error ? submitError.message : "Failed to add recipe to plan",
  })

  // Calculate week dates
  const thisWeekDate = getWeekStartDate(new Date(), config?.week_start_day ?? 1)
  const nextWeekDate = navigateWeek(thisWeekDate, "next")

  // Initialize custom week date
  useEffect(() => {
    if (open) {
      setCustomWeekDate(navigateWeek(nextWeekDate, "next"))
      setSelectedOption("this")
      reset()
    }
  }, [open, nextWeekDate, reset])

  const getSelectedWeekDate = () => {
    switch (selectedOption) {
      case "this":
        return thisWeekDate
      case "next":
        return nextWeekDate
      case "custom":
        return customWeekDate
    }
  }

  const formatWeekLabel = (dateStr: string) => {
    if (!dateStr) return ""
    const date = parseLocalDate(dateStr)
    const endDate = new Date(date)
    endDate.setDate(endDate.getDate() + 6)

    const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }
    return `${date.toLocaleDateString("en-US", options)} - ${endDate.toLocaleDateString("en-US", options)}`
  }

  const handleCustomPrev = () => {
    setCustomWeekDate((prev) => navigateWeek(prev, "prev"))
  }

  const handleCustomNext = () => {
    setCustomWeekDate((prev) => navigateWeek(prev, "next"))
  }

  const handleAddToPlan = async () => {
    if (!recipe) return

    await run(async () => {
      await addToPlan.mutateAsync({
        weekDate: getSelectedWeekDate(),
        recipeId: recipe.id,
      })
      onOpenChange(false)
    })
  }

  if (!recipe) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader className="pr-10">
          <DialogTitle className="flex items-center gap-2 font-display text-2xl font-medium">
            <CalendarPlus className="h-5 w-5" />
            Add to plan
          </DialogTitle>
          <DialogDescription>
            Add &quot;{recipe.name}&quot; to a weekly meal plan
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-4">
          {/* This Week Option */}
          <button
            type="button"
            aria-pressed={selectedOption === "this"}
            onClick={() => {
              setSelectedOption("this")
              if (error) clearError()
            }}
            className={cn(
              "w-full p-4 rounded-lg border-2 text-left transition-all",
              selectedOption === "this"
                ? "border-primary bg-primary/5"
                : "border-border hover:border-primary/50"
            )}
          >
            <div className="font-medium">This week</div>
            <div className="text-sm text-muted-foreground">
              {formatWeekLabel(thisWeekDate)}
            </div>
          </button>

          {/* Next Week Option */}
          <button
            type="button"
            aria-pressed={selectedOption === "next"}
            onClick={() => {
              setSelectedOption("next")
              if (error) clearError()
            }}
            className={cn(
              "w-full p-4 rounded-lg border-2 text-left transition-all",
              selectedOption === "next"
                ? "border-primary bg-primary/5"
                : "border-border hover:border-primary/50"
            )}
          >
            <div className="font-medium">Next week</div>
            <div className="text-sm text-muted-foreground">
              {formatWeekLabel(nextWeekDate)}
            </div>
          </button>

          {/* Custom Week Option */}
          <div className={cn(
            "rounded-lg border-2",
            selectedOption === "custom" ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
          )}>
            <button
              type="button"
              aria-pressed={selectedOption === "custom"}
              className="w-full p-4 text-left"
              onClick={() => {
                setSelectedOption("custom")
                if (error) clearError()
              }}
            >
              <span className="block font-medium">Another week</span>
              {selectedOption !== "custom" && (
                <span className="block text-sm text-muted-foreground">Select a different week</span>
              )}
            </button>
            {selectedOption === "custom" && (
              <div className="flex items-center justify-between gap-2 px-4 pb-4">
                <Button type="button" aria-label="Previous custom week" variant="outline" className="size-11 p-0" onClick={handleCustomPrev}>
                  <ChevronLeft className="size-4" />
                </Button>
                <span aria-live="polite" className="text-center text-sm font-medium">{formatWeekLabel(customWeekDate)}</span>
                <Button type="button" aria-label="Following custom week" variant="outline" className="size-11 p-0" onClick={handleCustomNext}>
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-lg">
            {error}
          </div>
        )}

        <DialogFooter className="flex-row flex-wrap justify-end">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleAddToPlan} disabled={addToPlan.isPending || isSubmitting}>
            {addToPlan.isPending || isSubmitting ? "Adding..." : "Add to plan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
