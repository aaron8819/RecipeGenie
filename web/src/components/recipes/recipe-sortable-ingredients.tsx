"use client"

// This file is lazy-loaded via next/dynamic in recipe-dialog.tsx so that the
// @dnd-kit bundle (~60–90 KB gzipped) is excluded from the initial JS payload
// and only fetched when the recipe dialog is first opened.

import React, { useState, useEffect } from "react"
import {
  DndContext,
  DragOverlay,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { AlertCircle, GripVertical, MoreVertical, Plus, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn, toFraction } from "@/lib/utils"
import { parseIngredientAmountLexeme, parseIngredientLine } from "@/lib/recipe-parser"
import {
  WHOLE_COUNT_UNIT,
  WHOLE_COUNT_UNIT_LABEL,
  getIngredientDisplayUnit,
} from "@/lib/ingredient-units"
import type { Ingredient } from "@/types/database"
import {
  validateIngredient,
  type IngredientValidationIssue,
} from "./recipe-dialog.validation"

// ─── constants / helpers ─────────────────────────────────────────────────────

const COMMON_UNITS = [
  WHOLE_COUNT_UNIT,
  "tsp", "tbsp", "cup", "oz", "fl oz", "lb",
  "g", "kg", "ml", "l",
  "pt", "qt", "gal",
  "can", "clove", "head", "piece", "slice", "pinch", "dash", "pkg",
]

function getUnitOptionLabel(unit: string): string {
  return unit === WHOLE_COUNT_UNIT ? WHOLE_COUNT_UNIT_LABEL : unit
}

function formatAmountInput(amount: Ingredient["amount"]): string {
  return typeof amount === "string" ? amount : toFraction(amount)
}

function getValidationMessage(issueCode: IngredientValidationIssue): string {
  switch (issueCode) {
    case 'missing-item': return 'Missing ingredient name'
    case 'unit-without-amount': return 'Unit specified without amount'
    case 'amount-without-unit': return 'Amount specified without unit'
    default: return 'Validation issue'
  }
}

// ─── SortableIngredientRow ────────────────────────────────────────────────────

function SortableIngredientRow({
  ingredient,
  index,
  onRemoveIngredient,
  onIngredientChange,
  onIngredientAlternativesChange,
  onIngredientParsed,
  ingredients,
  onKeyboardMoveIngredient,
  isEditing,
  editModeLayout,
  editModeTwoColLayout,
  editDocumentLayout,
  addRecipeModalLayout,
  isWideViewport,
  onBulkPasteIngredients,
  duplicateWarnings,
  currentSectionIndex,
  sectionOptions,
  includeNewUnsectionedOption,
  onMoveIngredient,
}: {
  ingredient: Ingredient
  index: number
  onRemoveIngredient: (index: number) => void
  onIngredientChange: (index: number, field: keyof Ingredient, value: string | number | null) => void
  onIngredientAlternativesChange?: (index: number, alternatives: string[]) => void
  onIngredientParsed: (index: number, ingredient: Ingredient) => void
  onBulkPasteIngredients: (index: number, text: string) => void
  onKeyboardMoveIngredient: (fromIndex: number, toIndex: number) => void
  ingredients: Ingredient[]
  isEditing: boolean
  editModeLayout?: boolean
  editModeTwoColLayout?: boolean
  editDocumentLayout?: boolean
  addRecipeModalLayout?: boolean
  isWideViewport?: boolean
  duplicateWarnings?: string[]
  currentSectionIndex?: number
  sectionOptions?: Array<{ value: number; label: string }>
  includeNewUnsectionedOption?: boolean
  onMoveIngredient?: (index: number, targetSectionIndex: number | null) => void
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: index.toString() })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  const [amountStr, setAmountStr] = useState(() =>
    formatAmountInput(ingredient.amount)
  )
  useEffect(() => {
    setAmountStr(formatAmountInput(ingredient.amount))
  }, [ingredient.amount])

  const [showCustomUnit, setShowCustomUnit] = useState(
    () => !!ingredient.unit && !COMMON_UNITS.includes(ingredient.unit)
  )
  const [mobilePrepOpen, setMobilePrepOpen] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  useEffect(() => {
    if (!actionsOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      setActionsOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape, true)
    return () => window.removeEventListener('keydown', closeOnEscape, true)
  }, [actionsOpen])

  const issues = validateIngredient(ingredient)
  const hasIssues = issues.length > 0
  const issueMessages = issues.map(getValidationMessage)
  const rowWarnings = [...issueMessages, ...(duplicateWarnings || [])]
  const hasRowWarnings = rowWarnings.length > 0
  const stackedGroupBadge = ingredient.groupLabel ? (
    <div className="pl-6 sm:pl-9">
      <span className="inline-flex rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-600 dark:bg-zinc-800 dark:text-stone-300">
        {ingredient.groupLabel}
      </span>
    </div>
  ) : null
  const gridGroupBadge = ingredient.groupLabel ? (
    <div className="col-span-full pl-11">
      <span className="inline-flex rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-600 dark:bg-zinc-800 dark:text-stone-300">
        {ingredient.groupLabel}
      </span>
    </div>
  ) : null

  const maybeParseSingleLineIngredient = (rawValue: string) => {
    const parsed = parseIngredientLine(rawValue)
    if (!parsed.item) {
      return
    }

    const looksStructured =
      parsed.amount !== null ||
      !!parsed.unit ||
      !!parsed.modifier ||
      normalizeForComparison(parsed.item) !== normalizeForComparison(rawValue)

    if (!looksStructured) {
      return
    }

    if (ingredient.amount !== null || ingredient.unit.trim() || ingredient.modifier?.trim()) {
      return
    }

    onIngredientParsed(index, parsed)
  }

  const handleDragHandleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    listeners?.onKeyDown?.(event)

    if (event.defaultPrevented) return

    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
      return
    }

    const nextIndex = event.key === "ArrowUp" ? index - 1 : index + 1

    if (nextIndex < 0 || nextIndex >= ingredients.length) {
      return
    }

    event.preventDefault()
    onKeyboardMoveIngredient(index, nextIndex)
  }

  const compactInput = editModeTwoColLayout
  const addRecipeInput = addRecipeModalLayout
  const documentInput = editDocumentLayout
  const dragHandle = isEditing || addRecipeModalLayout ? (
    <button
      type="button"
      ref={setActivatorNodeRef}
      className={cn(
        "touch-none cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground flex-shrink-0",
        editDocumentLayout ? "flex h-10 w-9 items-center justify-center rounded-lg hover:bg-muted" :
        editModeLayout ? "flex items-center justify-center w-full h-9" :
        editModeTwoColLayout ? "flex items-center justify-center" :
        addRecipeModalLayout ? "flex items-center justify-center text-lg" :
        "p-1 -ml-1",
        !isWideViewport && "min-h-[44px] min-w-[44px]"
      )}
      aria-label={`Reorder ingredient ${index + 1}: ${ingredient.item || 'unnamed'}`}
      {...attributes}
      {...listeners}
      onKeyDown={handleDragHandleKeyDown}
    >
      <GripVertical className="h-4 w-4" />
    </button>
  ) : null

  const amountInput = (
    <Input
      aria-label={`Amount for ingredient ${index + 1}`}
      className={cn(
        editModeLayout ? "w-full min-w-0 text-sm py-2.5 px-2 text-center rounded-xl border-stone-200 dark:border-zinc-700 bg-muted/50 dark:bg-zinc-900/50" : compactInput ? "w-16 text-center text-sm py-2 rounded-lg bg-background border-stone-200 dark:border-zinc-800" : addRecipeInput ? "w-full min-w-0 text-sm py-1 rounded-lg text-center bg-stone-50 dark:bg-zinc-800/50 border-none focus-visible:ring-0" : "w-20",
        documentInput && "w-full min-w-0 rounded-lg border-stone-200 bg-background px-3 py-2 text-center text-sm dark:border-zinc-800",
        issues.includes('unit-without-amount') && "border-amber-400 dark:border-amber-500"
      )}
      type="text"
      inputMode="decimal"
      placeholder="Amt"
      value={amountStr}
      onChange={(e) => setAmountStr(e.target.value)}
      onBlur={() => {
        const parsed = parseIngredientAmountLexeme(amountStr)
        onIngredientChange(index, "amount", parsed)
        setAmountStr(parsed ?? "")
      }}
    />
  )
  const unitInputClass = cn(
    editModeLayout ? "w-full min-w-0 text-sm py-2.5 px-2 rounded-xl border-stone-200 dark:border-zinc-700 bg-muted/50 dark:bg-zinc-900/50" : documentInput ? "w-full min-w-0 truncate rounded-lg border-stone-200 bg-background px-2 py-2 text-xs dark:border-zinc-800" : compactInput ? "w-24 text-sm py-2 px-3 rounded-lg bg-background border-stone-200 dark:border-zinc-800" : addRecipeInput ? "w-full min-w-0 text-sm py-1 px-2 rounded-lg bg-stone-50 dark:bg-zinc-800/50 border-none" : "w-24 border-input",
    issues.includes('amount-without-unit') && "border-amber-400 dark:border-amber-500"
  )
  const unitInput = showCustomUnit || (ingredient.unit && !COMMON_UNITS.includes(ingredient.unit)) ? (
    <Input
      aria-label={`Unit for ingredient ${index + 1}`}
      className={unitInputClass}
      placeholder="Unit"
      value={ingredient.unit}
      onChange={(e) => onIngredientChange(index, "unit", e.target.value)}
      autoFocus={showCustomUnit}
    />
  ) : (
    <select
      aria-label={`Unit for ingredient ${index + 1}`}
      className={cn("cursor-pointer bg-transparent text-foreground", unitInputClass)}
      value={ingredient.unit || ""}
      onChange={(e) => {
        if (e.target.value === "__custom__") {
          setShowCustomUnit(true)
          onIngredientChange(index, "unit", "")
        } else {
          onIngredientChange(index, "unit", e.target.value)
        }
      }}
    >
      <option value="">—</option>
      {COMMON_UNITS.map((u) => (
        <option key={u} value={u}>{getUnitOptionLabel(u)}</option>
      ))}
      <option value="__custom__">Other…</option>
    </select>
  )
  const itemInput = (
    <Input
      aria-label={`Ingredient ${index + 1}`}
      className={cn(
        editModeLayout ? "w-full min-w-0 text-sm py-2.5 px-3 rounded-xl border-stone-200 dark:border-zinc-700 bg-muted/50 dark:bg-zinc-900/50" : compactInput ? "flex-1 min-w-0 text-sm py-2 px-3 rounded-lg bg-background border-stone-200 dark:border-zinc-800" : addRecipeInput ? "flex-1 min-w-0 text-sm py-1 px-1 bg-transparent border-none focus-visible:ring-0 placeholder:text-stone-400" : "flex-1",
        documentInput && "w-full min-w-0 rounded-lg border-stone-200 bg-background px-3 py-2 text-sm dark:border-zinc-800",
        issues.includes('missing-item') && "border-amber-400 dark:border-amber-500"
      )}
      placeholder="Ingredient"
      value={ingredient.item}
      onChange={(e) => onIngredientChange(index, "item", e.target.value)}
      onBlur={(e) => maybeParseSingleLineIngredient(e.target.value)}
      onPaste={(e) => {
        const pastedText = e.clipboardData.getData("text")
        if (!/[\r\n]/.test(pastedText)) return
        e.preventDefault()
        onBulkPasteIngredients(index, pastedText)
      }}
    />
  )
  const modifierInput = (
    <Input
      aria-label={`Prep for ingredient ${index + 1}`}
      className={editModeLayout ? "w-full min-w-0 text-sm py-2.5 px-3 rounded-xl border-stone-200 dark:border-zinc-700 bg-muted/50 dark:bg-zinc-900/50" : documentInput ? "w-full min-w-0 rounded-lg border-stone-200 bg-background px-3 py-2 text-sm dark:border-zinc-800" : compactInput ? "w-24 min-w-0 text-sm py-2 px-3 rounded-lg bg-background border-stone-200 dark:border-zinc-800 flex-shrink-0" : addRecipeInput ? "flex-1 min-w-0 text-sm py-1 px-1 bg-transparent border-none focus-visible:ring-0 placeholder:text-stone-400" : "w-32"}
      placeholder="prep (e.g. diced)"
      value={ingredient.modifier || ""}
      onChange={(e) => onIngredientChange(index, "modifier", e.target.value || null)}
    />
  )
  const deleteButton = (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => onRemoveIngredient(index)}
      className={editDocumentLayout ? "h-10 w-10 flex-shrink-0 text-muted-foreground hover:text-destructive" : editModeLayout ? "text-muted-foreground hover:text-destructive flex items-center justify-center h-9 w-9 rounded-lg" : editModeTwoColLayout ? "text-muted-foreground hover:text-destructive opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex-shrink-0" : addRecipeModalLayout ? cn("text-muted-foreground hover:text-destructive transition-opacity flex-shrink-0 text-lg p-0", isWideViewport ? "opacity-0 group-hover:opacity-100" : "opacity-100") : ""}
      aria-label={`Delete ingredient ${index + 1}: ${ingredient.item || 'unnamed'}`}
    >
      <Trash2 className="h-4 w-4" />
    </Button>
  )
  const semanticControls = (
    <div className="mt-3 space-y-2 border-t border-stone-100 pt-3 dark:border-zinc-800">
      {!editDocumentLayout && sectionOptions && onMoveIngredient && currentSectionIndex !== undefined ? (
        <label className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="font-semibold">Section</span>
          <select
            aria-label={`Section for ingredient ${index + 1}`}
            value={currentSectionIndex}
            onChange={(event) => {
              const value = event.target.value
              onMoveIngredient(
                index,
                value === "new-unsectioned" ? null : Number(value)
              )
            }}
            className="min-h-10 min-w-0 max-w-full flex-1 rounded-lg border border-stone-200 bg-background px-3 text-foreground dark:border-zinc-700"
          >
            {sectionOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
            {includeNewUnsectionedOption ? (
              <option value="new-unsectioned">Unsectioned (new)</option>
            ) : null}
          </select>
        </label>
      ) : null}

      {ingredient.alternatives?.map((alternative, alternativeIndex) => (
        <label
          key={alternativeIndex}
          className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
        >
          <span className="w-20 shrink-0 font-semibold">Alternative</span>
          <Input
            aria-label={`Alternative ${alternativeIndex + 1} for ingredient ${index + 1}`}
            value={alternative}
            onChange={(event) => {
              const nextAlternatives = [...(ingredient.alternatives || [])]
              nextAlternatives[alternativeIndex] = event.target.value
              onIngredientAlternativesChange?.(index, nextAlternatives)
            }}
            className="min-w-0 flex-1"
          />
          {onIngredientAlternativesChange ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() =>
                onIngredientAlternativesChange(
                  index,
                  (ingredient.alternatives || []).filter(
                    (_, currentIndex) => currentIndex !== alternativeIndex
                  )
                )
              }
              aria-label={`Remove alternative ${alternativeIndex + 1} from ingredient ${index + 1}`}
              className="shrink-0 text-muted-foreground hover:text-destructive"
            >
              <X className="h-4 w-4" />
            </Button>
          ) : null}
        </label>
      ))}

      {!editDocumentLayout && onIngredientAlternativesChange ? (
        <button
          type="button"
          onClick={() =>
            onIngredientAlternativesChange(index, [
              ...(ingredient.alternatives || []),
              "",
            ])
          }
          className="inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-primary transition-opacity hover:opacity-80"
        >
          <Plus className="h-3.5 w-3.5" />
          Add alternative
        </button>
      ) : null}
    </div>
  )

  if (addRecipeModalLayout) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        data-has-issues={hasRowWarnings ? "true" : undefined}
        className={cn(
          "bg-background dark:bg-zinc-900 border border-stone-100 dark:border-zinc-800 p-1.5 rounded-xl group relative",
          isDragging && "z-50",
          hasRowWarnings && "ring-2 ring-amber-400/50 bg-amber-50/50 dark:bg-amber-950/20"
        )}
      >
        {hasRowWarnings && (
          <div
            className="absolute -top-2 -right-2 z-10"
            title={rowWarnings.join(', ')}
          >
            <div className="bg-amber-500 text-white rounded-full p-1 shadow-sm">
              <AlertCircle className="h-3.5 w-3.5" />
            </div>
          </div>
        )}
        {stackedGroupBadge}
        {isWideViewport ? (
          <div className="grid grid-cols-[24px_1fr_60px_80px_1fr_32px] gap-3 items-center">
            {dragHandle}
            {itemInput}
            {amountInput}
            {unitInput}
            {modifierInput}
            {deleteButton}
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              {dragHandle}
              <div className="flex-1 min-w-0">{itemInput}</div>
              {deleteButton}
            </div>
            <div className="flex items-center gap-2 pl-6">
              {amountInput}
              {unitInput}
              {modifierInput}
            </div>
          </div>
        )}
        {semanticControls}
        {rowWarnings.length > 0 ? (
          <p className="px-2 pt-1 text-[11px] text-amber-700 dark:text-amber-400">
            {rowWarnings.join(" • ")}
          </p>
        ) : null}
      </div>
    )
  }

  if (editDocumentLayout) {
    const actions = (
      <DropdownMenu modal open={actionsOpen} onOpenChange={setActionsOpen}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon"
            aria-label={`Actions for ingredient ${index + 1}: ${ingredient.item || 'unnamed'}`}
            className="h-10 w-10 shrink-0 text-muted-foreground">
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end"
          className="z-[70] min-w-44 border-stone-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          {onIngredientAlternativesChange && (
            <DropdownMenuItem onSelect={() => onIngredientAlternativesChange(index, [...(ingredient.alternatives || []), ''])}>
              Add alternative
            </DropdownMenuItem>
          )}
          {sectionOptions && onMoveIngredient && currentSectionIndex !== undefined && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Move to section</DropdownMenuSubTrigger>
              <DropdownMenuSubContent
                className="z-[70] max-h-64 overflow-y-auto border-stone-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                {sectionOptions.map((option) => (
                  <DropdownMenuItem key={option.value}
                    disabled={option.value === currentSectionIndex}
                    onSelect={() => onMoveIngredient(index, option.value)}>
                    {option.label}
                  </DropdownMenuItem>
                ))}
                {includeNewUnsectionedOption && (
                  <DropdownMenuItem onSelect={() => onMoveIngredient(index, null)}>
                    Unsectioned (new)
                  </DropdownMenuItem>
                )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuItem disabled={index === 0}
            onSelect={() => onKeyboardMoveIngredient(index, index - 1)}>Move up</DropdownMenuItem>
          <DropdownMenuItem disabled={index === ingredients.length - 1}
            onSelect={() => onKeyboardMoveIngredient(index, index + 1)}>Move down</DropdownMenuItem>
          <DropdownMenuItem className="text-destructive focus:text-destructive"
            onSelect={() => onRemoveIngredient(index)}>Delete ingredient</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
    return (
      <div
        ref={setNodeRef}
        style={style}
        data-has-issues={hasRowWarnings ? "true" : undefined}
        className={cn(
          "group border-b border-stone-200 bg-background py-1.5 last:border-b-0 dark:border-zinc-800 sm:py-2",
          isDragging && "z-50",
          hasRowWarnings && "border-amber-300 bg-amber-50/60 ring-2 ring-amber-300/40 dark:border-amber-700 dark:bg-amber-950/20"
        )}
      >
        {stackedGroupBadge}
        <div className="grid min-w-0 grid-cols-[40px_minmax(0,1fr)_40px] items-center gap-x-1 gap-y-1 sm:grid-cols-[40px_minmax(0,2fr)_76px_120px_minmax(0,1.2fr)_40px] sm:gap-x-2 sm:gap-y-2">
          <div className="row-start-1">{dragHandle}</div>
          <div className="col-start-2 row-start-1 min-w-0">{itemInput}</div>
          <div className="col-span-2 col-start-2 row-start-2 grid min-w-0 grid-cols-[64px_80px_minmax(0,1fr)] items-center gap-1.5 sm:contents">
            <div className="min-w-0 sm:col-start-3 sm:row-start-1">{amountInput}</div>
            <div className="min-w-0 sm:col-start-4 sm:row-start-1">{unitInput}</div>
            <div className="hidden min-w-0 sm:col-start-5 sm:row-start-1 sm:block">{modifierInput}</div>
            <button type="button"
              aria-label={`Edit prep for ingredient ${index + 1}`}
              title={ingredient.modifier || 'Add prep'}
              onClick={() => setMobilePrepOpen(true)}
              className={cn(
                "flex h-11 min-w-0 items-center rounded-lg px-1 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:hidden",
                ingredient.modifier ? "text-foreground" : "font-semibold text-primary"
              )}
            >
              <span className="truncate">{ingredient.modifier ? `Prep: ${ingredient.modifier}` : '+ Prep'}</span>
            </button>
          </div>
          <div className="col-start-3 row-start-1 sm:col-start-6">{actions}</div>
          {mobilePrepOpen && (
            <div className="col-span-2 col-start-2 row-start-3 min-w-0 sm:hidden">
              <Input
                aria-label={`Prep for ingredient ${index + 1}`}
                autoFocus
                className="w-full min-w-0 rounded-lg border-stone-200 bg-background px-3 text-sm dark:border-zinc-800"
                placeholder="Prep (e.g. finely chopped)"
                value={ingredient.modifier || ''}
                onChange={(event) => onIngredientChange(index, 'modifier', event.target.value || null)}
                onBlur={() => setMobilePrepOpen(false)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    setMobilePrepOpen(false)
                  }
                }}
              />
            </div>
          )}
        </div>
        {ingredient.alternatives?.length ? (
          <div className="ml-10 mt-1 space-y-1 border-l-2 border-primary/20 pl-3">
            {ingredient.alternatives.map((alternative, alternativeIndex) => (
              <div key={alternativeIndex} className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-[11px] font-semibold text-primary">OR</span>
                <Input aria-label={`Alternative ${alternativeIndex + 1} for ingredient ${index + 1}`}
                  value={alternative}
                  onChange={(event) => {
                    const next = [...(ingredient.alternatives || [])]
                    next[alternativeIndex] = event.target.value
                    onIngredientAlternativesChange?.(index, next)
                  }}
                  className="h-9 min-w-0 flex-1" />
                <Button type="button" variant="ghost" size="icon"
                  aria-label={`Remove alternative ${alternativeIndex + 1} from ingredient ${index + 1}`}
                  onClick={() => onIngredientAlternativesChange?.(index, (ingredient.alternatives || []).filter((_, i) => i !== alternativeIndex))}
                  className="h-9 w-9 shrink-0 text-muted-foreground hover:text-destructive">
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        ) : null}
        {rowWarnings.length > 0 ? (
          <div className="mt-2 flex items-start gap-2 rounded-lg bg-amber-100/80 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
            <span>{rowWarnings.join(" • ")}</span>
          </div>
        ) : null}
      </div>
    )
  }

  if (editModeTwoColLayout) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        data-has-issues={hasRowWarnings ? "true" : undefined}
        className={`flex flex-col gap-2 sm:flex-row sm:items-center group ${isDragging ? "z-50" : ""}`}
      >
        {stackedGroupBadge}
        <div className="flex items-center gap-2 sm:flex-[3]">
          {dragHandle}
          <div className="flex-1 min-w-0">
            {itemInput}
          </div>
        </div>
        <div className="flex items-center gap-2 pl-6 sm:pl-0 sm:flex-[2]">
          {amountInput}
          {unitInput}
          {modifierInput}
          {deleteButton}
        </div>
        {rowWarnings.length > 0 ? (
          <p className="pl-6 text-[11px] text-amber-700 dark:text-amber-400 sm:basis-full sm:pl-9">
            {rowWarnings.join(" • ")}
          </p>
        ) : null}
      </div>
    )
  }

  if (editModeLayout) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        data-has-issues={hasRowWarnings ? "true" : undefined}
        className={`grid grid-cols-[32px_2fr_0.8fr_1fr_1.5fr_32px] gap-3 items-center group px-1 ${isDragging ? "z-50" : ""}`}
      >
        {gridGroupBadge}
        {dragHandle}
        {itemInput}
        {amountInput}
        {unitInput}
        {modifierInput}
        {deleteButton}
        {rowWarnings.length > 0 ? (
          <p className="col-span-full pl-11 text-[11px] text-amber-700 dark:text-amber-400">
            {rowWarnings.join(" • ")}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-has-issues={hasRowWarnings ? "true" : undefined}
      className={`flex gap-2 items-center ${isDragging ? "z-50" : ""}`}
    >
      {dragHandle}
      {itemInput}
      {amountInput}
      {unitInput}
      {modifierInput}
      {deleteButton}
      {rowWarnings.length > 0 ? (
        <p className="basis-full pl-6 text-[11px] text-amber-700 dark:text-amber-400">
          {rowWarnings.join(" • ")}
        </p>
      ) : null}
    </div>
  )
}

// ─── IngredientDragOverlay ────────────────────────────────────────────────────

function IngredientDragOverlay({ ingredient }: { ingredient: Ingredient }) {
  const displayUnit = getIngredientDisplayUnit(ingredient.unit)
  const quantityText = ingredient.amount
    ? `${ingredient.amount}${displayUnit ? ` ${displayUnit}` : ""}`
    : ""

  return (
    <div className="flex gap-2 items-center bg-card border rounded-lg p-2 shadow-lg">
      <GripVertical className="h-4 w-4 text-muted-foreground" />
      <span className="flex-1 text-sm">
        {quantityText
          ? `${quantityText} ${ingredient.item}${ingredient.modifier ? `, ${ingredient.modifier}` : ""}`
          : `${ingredient.item || "Ingredient"}${ingredient.modifier ? `, ${ingredient.modifier}` : ""}`}
      </span>
    </div>
  )
}

// ─── SortableIngredientList (public export) ───────────────────────────────────

export interface SortableIngredientListProps {
  ingredients: Ingredient[]
  /** true = edit-recipe layout; false = add-recipe modal layout */
  editModeTwoColLayout?: boolean
  editDocumentLayout?: boolean
  addRecipeModalLayout?: boolean
  isWideViewport?: boolean
  onReorderIngredients: (event: DragEndEvent) => void
  onRemoveIngredient: (index: number) => void
  onIngredientChange: (index: number, field: keyof Ingredient, value: string | number | null) => void
  onIngredientAlternativesChange?: (index: number, alternatives: string[]) => void
  onIngredientParsed: (index: number, ingredient: Ingredient) => void
  onBulkPasteIngredients: (index: number, text: string) => void
  duplicateWarningsByRow?: Record<number, string[]>
  currentSectionIndex?: number
  sectionOptions?: Array<{ value: number; label: string }>
  includeNewUnsectionedOption?: boolean
  onMoveIngredient?: (index: number, targetSectionIndex: number | null) => void
}

export function SortableIngredientList({
  ingredients,
  editModeTwoColLayout,
  editDocumentLayout,
  addRecipeModalLayout,
  isWideViewport,
  onReorderIngredients,
  onRemoveIngredient,
  onIngredientChange,
  onIngredientAlternativesChange,
  onIngredientParsed,
  onBulkPasteIngredients,
  duplicateWarningsByRow,
  currentSectionIndex,
  sectionOptions,
  includeNewUnsectionedOption,
  onMoveIngredient,
}: SortableIngredientListProps) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { delay: 150, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string)
  }

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null)
    onReorderIngredients(event)
  }

  const handleKeyboardMoveIngredient = (fromIndex: number, toIndex: number) => {
    onReorderIngredients({
      active: { id: fromIndex.toString() },
      over: { id: toIndex.toString() },
    } as DragEndEvent)
  }

  const activeIngredient = activeId ? ingredients[parseInt(activeId)] : null
  const ingredientIds = ingredients.map((_, i) => i.toString())

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={ingredientIds} strategy={verticalListSortingStrategy}>
        {addRecipeModalLayout ? (
          <div className="space-y-2">
            {isWideViewport && (
              <div className="grid grid-cols-[24px_1fr_60px_80px_1fr_32px] gap-3 px-2 text-[9px] font-bold uppercase text-stone-400 dark:text-stone-500">
                <span aria-hidden="true" />
                <span>Ingredient</span>
                <span>Amt</span>
                <span>Unit</span>
                <span>Modifier</span>
                <span aria-hidden="true" />
              </div>
            )}
            {ingredients.map((ingredient, index) => (
              <SortableIngredientRow
                key={index}
                ingredient={ingredient}
                index={index}
                onRemoveIngredient={onRemoveIngredient}
                onIngredientChange={onIngredientChange}
                onIngredientAlternativesChange={onIngredientAlternativesChange}
                onIngredientParsed={onIngredientParsed}
                onBulkPasteIngredients={onBulkPasteIngredients}
                onKeyboardMoveIngredient={handleKeyboardMoveIngredient}
                duplicateWarnings={duplicateWarningsByRow?.[index]}
                ingredients={ingredients}
                isEditing={true}
                addRecipeModalLayout
                isWideViewport={isWideViewport}
                currentSectionIndex={currentSectionIndex}
                sectionOptions={sectionOptions}
                includeNewUnsectionedOption={includeNewUnsectionedOption}
                onMoveIngredient={onMoveIngredient}
              />
            ))}
          </div>
        ) : editDocumentLayout ? (
          <div>
            <div className="hidden grid-cols-[40px_minmax(0,2fr)_76px_120px_minmax(0,1.2fr)_40px] gap-2 px-1 pb-1 text-[10px] font-bold uppercase text-muted-foreground sm:grid">
              <span aria-hidden="true" />
              <span>Ingredient</span>
              <span>Amount</span>
              <span>Unit</span>
              <span>Prep</span>
              <span aria-hidden="true" />
            </div>
            {ingredients.map((ingredient, index) => (
              <SortableIngredientRow
                key={index}
                ingredient={ingredient}
                index={index}
                onRemoveIngredient={onRemoveIngredient}
                onIngredientChange={onIngredientChange}
                onIngredientAlternativesChange={onIngredientAlternativesChange}
                onIngredientParsed={onIngredientParsed}
                onBulkPasteIngredients={onBulkPasteIngredients}
                onKeyboardMoveIngredient={handleKeyboardMoveIngredient}
                duplicateWarnings={duplicateWarningsByRow?.[index]}
                ingredients={ingredients}
                isEditing={true}
                editDocumentLayout
                currentSectionIndex={currentSectionIndex}
                sectionOptions={sectionOptions}
                includeNewUnsectionedOption={includeNewUnsectionedOption}
                onMoveIngredient={onMoveIngredient}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-2 max-h-[280px] sm:max-h-[350px] overflow-y-auto pr-2 scrollbar-recipe-dialog">
            {ingredients.map((ingredient, index) => (
              <SortableIngredientRow
                key={index}
                ingredient={ingredient}
                index={index}
                onRemoveIngredient={onRemoveIngredient}
                onIngredientChange={onIngredientChange}
                onIngredientAlternativesChange={onIngredientAlternativesChange}
                onIngredientParsed={onIngredientParsed}
                onBulkPasteIngredients={onBulkPasteIngredients}
                onKeyboardMoveIngredient={handleKeyboardMoveIngredient}
                duplicateWarnings={duplicateWarningsByRow?.[index]}
                ingredients={ingredients}
                isEditing={true}
                editModeTwoColLayout
                currentSectionIndex={currentSectionIndex}
                sectionOptions={sectionOptions}
                includeNewUnsectionedOption={includeNewUnsectionedOption}
                onMoveIngredient={onMoveIngredient}
              />
            ))}
          </div>
        )}
      </SortableContext>
      <DragOverlay>
        {activeIngredient ? <IngredientDragOverlay ingredient={activeIngredient} /> : null}
      </DragOverlay>
    </DndContext>
  )
}

function normalizeForComparison(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase()
}
