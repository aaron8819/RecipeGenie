'use client';

import { getAuthoredYieldText } from "@/lib/recipe-quantity"
import { useRef, useState } from 'react';
import { ArrowLeftRight, Loader2 } from 'lucide-react';
import { useRecipes } from '@/hooks/use-recipes';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { suggestMeals, mealSignals } from '@/lib/meal-suggestions';
import { getSwapRecipe } from '@/lib/meal-planner';
import { getErrorMessage } from '@/lib/utils';
import type { Recipe } from '@/types/database';
import { scheduleDayLabel } from './meal-planner.utils';

interface SwapMealDialogProps {
  recent?: ReadonlyMap<string, string>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipe: Recipe;
  plannedRecipeIds: string[];
  days: { date: Date; dayName: string }[];
  initialDayOfWeek: number;
  dayAssignments?: Record<string, number>;
  shoppingRecipeIds?: ReadonlySet<string>;
  onSubmit: (replacementRecipeId: string, dayOfWeek: number) => Promise<void>;
  onCloseAutoFocus?: (event: Event) => void;
}

export function SwapMealDialog(props: SwapMealDialogProps) {
  return props.open ? <OpenSwapMealDialog {...props} /> : null;
}

function OpenSwapMealDialog({
  recent,
  onOpenChange,
  recipe,
  plannedRecipeIds,
  days,
  initialDayOfWeek,
  dayAssignments,
  shoppingRecipeIds,
  onSubmit,
  onCloseAutoFocus,
}: SwapMealDialogProps) {
  const { data: recipes, isLoading, isError, refetch } = useRecipes();
  const [search, setSearch] = useState('');
  const [day, setDay] = useState(initialDayOfWeek);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const planned = new Set(plannedRecipeIds);
  const otherDays = plannedRecipeIds
    .filter((id) => id !== recipe.id)
    .map((id) => dayAssignments?.[id]);
  const outgoingInShopping = shoppingRecipeIds?.has(recipe.id);
  const matches = suggestMeals((recipes || []).filter((candidate) =>
    `${candidate.name} ${candidate.category}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  ), recent, planned, recipe.category);
  const randomAvailable = (recipes || []).some(
    (candidate) =>
      candidate.category === recipe.category && !planned.has(candidate.id),
  );

  async function submit(id: string) {
    if (lock.current || planned.has(id)) return;
    lock.current = true;
    setPending(id);
    setError(null);
    try {
      await onSubmit(id, day);
      onOpenChange(false);
    } catch (error) {
      setError(
        getErrorMessage(error, 'Could not swap this meal. Please try again.'),
      );
    } finally {
      lock.current = false;
      setPending(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!lock.current) onOpenChange(open);
      }}
    >
      <DialogContent
        className="max-w-xl max-h-[90dvh] flex flex-col overflow-y-auto bg-shell p-4 sm:p-8"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader className="shrink-0 pr-10">
          <DialogTitle className="font-display text-2xl font-medium">
            Swap meal
          </DialogTitle>
          <DialogDescription className="break-words text-foreground/80">
            Choose a recipe to replace <strong>{recipe.name}</strong>.{' '}
            {outgoingInShopping
              ? 'Its ingredients stay in Shopping. Review them under “Recipes in list” after the swap.'
              : 'Swapping changes the plan only. Your shopping list stays the same.'}
          </DialogDescription>
        </DialogHeader>
        <label className="shrink-0 space-y-2 text-sm">
          <span>Scheduled day</span>
          <select
            aria-label="Scheduled day"
            value={day}
            onChange={(event) => setDay(Number(event.target.value))}
            disabled={pending !== null}
            className="h-11 w-full rounded-lg border border-border-warm bg-card px-3 text-foreground"
          >
            {days.map(({ date }) => (
              <option key={date.getDay()} value={date.getDay()}>
                {scheduleDayLabel(date, otherDays, true)}
                {date.getDay() === dayAssignments?.[recipe.id] && ' · Same day'}
              </option>
            ))}
          </select>
        </label>
        <Input
          aria-label="Search recipes to swap"
          placeholder="Search recipes…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          disabled={pending !== null}
          className="h-11 shrink-0"
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div
          className="min-h-24 flex-1 overflow-y-auto"
          data-testid="swap-meal-results"
        >
          {isLoading ? (
            <p role="status">Loading recipes…</p>
          ) : isError ? (
            <div role="alert">
              <p>Could not load recipes.</p>
              <Button className="h-11" onClick={() => void refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-border-warm">
              {!matches.length && (
                <p className="py-4 text-sm">No recipes match your search.</p>
              )}
              {matches.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  disabled={planned.has(candidate.id) || pending !== null}
                  onClick={() => void submit(candidate.id)}
                  aria-label={`Swap with ${candidate.name}`}
                  className="flex min-h-16 w-full items-center gap-3 py-3 text-left hover:bg-muted disabled:opacity-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{candidate.name}</span>
                    <span className="block text-xs text-foreground/80">
                      {getAuthoredYieldText(candidate.yield_metadata, candidate.servings)} · {candidate.category}
                      {mealSignals(candidate, recent) && ' · ' + mealSignals(candidate, recent)}
                      {shoppingRecipeIds?.has(candidate.id) && ' · Has a Shopping selection'}
                      {planned.has(candidate.id)
                        ? ' · Already planned this week'
                        : ''}
                    </span>
                  </span>
                  {pending === candidate.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowLeftRight className="h-4 w-4 shrink-0" aria-hidden />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="shrink-0 flex flex-wrap justify-end gap-2 border-t border-border-warm bg-shell pt-4">
          <Button
            variant="ghost"
            className="h-11 text-foreground"
            disabled={pending !== null}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            variant="outline"
            className="h-11"
            disabled={!randomAvailable || pending !== null}
            onClick={() => {
              const replacement = getSwapRecipe(
                recipes || [],
                recipe.category,
                plannedRecipeIds,
              );
              if (replacement) void submit(replacement.id);
            }}
          >
            Surprise me
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
