"use client"

import {
  type MouseEvent,
  type Ref,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { flushSync } from "react-dom"
import "./recipe-detail.css"
import {
  analyzeRecipeInstructions,
  instructionAmounts,
  type InstructionStep,
} from "@/lib/recipe-instruction-quantities"
import { readingAlternatives, readingModifier } from "@/lib/recipe-quantity"
import { eggName, readingIngredient, readingQuantity } from "@/lib/recipe-reading-quantity"
import { RecipeSource } from "./recipe-source"
import { CookingFeedback } from "./cooking-feedback"
import { RecipeCookingGuide } from "./recipe-cooking-guide"
import Image from "next/image"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  CalendarPlus,
  ChefHat,
  Check,
  ChevronDown,
  Heart,
  Info,
  ListChecks,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Copy,
  MoreHorizontal,
  Share2,
  ShoppingCart,
  Trash2,
  UtensilsCrossed,
} from "lucide-react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  recipePlainText,
} from "@/lib/recipe-plain-text"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import {
  useCategories,
  useDeleteRecipe,
  useRecipe,
  useToggleFavorite,
} from "@/hooks/use-recipes"
import {
  useMarkRecipeAsMade,
  useRecipeHistoryStats,
  useUnmarkRecipeAsMade,
} from "@/hooks/use-planner"
import { useAddToShoppingList } from "@/hooks/use-shopping"
import { useUndoToast } from "@/hooks/use-undo-toast"
import {
  flattenRecipeIngredients,
  formatRecipeTime,
  normalizeRecipeNotes,
} from "@/lib/recipe-structure"
import {
  returnFromRecipeDetail,
  type RecipeDetailSource,
} from "@/lib/recipe-detail-navigation"
import {
  assertRecipeScalingFeasible,
  getAuthoredYieldText,
  getScalingBasis,
  getSelectedYieldText,
} from "@/lib/recipe-quantity"
export { scaleIngredientAmount } from "@/lib/recipe-quantity"

import { getRecipeStatsMap } from "@/lib/recipe-history-stats"
import { formatShoppingAddMessage } from "@/lib/shopping-feedback"
import { getRecipeImageUrl } from "@/lib/supabase/storage"
import { getErrorMessage } from "@/lib/utils"
import type { Recipe } from "@/types/database"
import { AddToPlanDialog } from "./add-to-plan-dialog"
import { ShoppingSelectionDialog } from "@/components/shopping/shopping-selection-dialog"
import type { ShoppingRecipeSelection } from "@/lib/shopping-selection"
import { RecipeAuditDialog } from "./recipe-audit-dialog"
import { RecipeDialog } from "./recipe-dialog"
import { ShareRecipeDialog } from "./share-recipe-dialog"

function renderInstruction(step: InstructionStep, basis: number, servings: number) {
  const amounts = instructionAmounts(step, basis, servings)
  const content = []
  let accessibleText = ""
  let cursor = 0
  for (const amount of amounts) {
    const { start, end, text } = amount
    const before = step.text.slice(cursor, start)
    const egg = /^(?:(?:large|medium|small|whole) )?egg(?: white| yolk)?s?\b(?! (?:white|yolk|wash|noodle))/i.exec(step.text.slice(end))?.[0]
    const suffix = egg ? " " + eggName(egg, amount) : /\p{L}/u.test(step.text.charAt(end)) ? " " : ""
    content.push(before, <strong key={start}>{text}</strong>, suffix)
    accessibleText += before + text + suffix
    cursor = end + (egg?.length ?? 0)
  }
  const tail = step.text.slice(cursor)
  content.push(tail)
  const ingredients = new Map<number, string | null>()
  const writtenIngredients: { name: string; quantity: string }[] = []
  for (const ref of step.references) {
    const id = ref.ingredientIndex
    if (id === null) {
      // Keep an explicit amount by its authored name, without guessing which
      // ingredient row to debit or adding it to the full checklist.
      const measure = amounts.find(a => a.start === ref.measurement?.start)
      if (measure) writtenIngredients.push({
        name: eggName(step.text.slice(ref.start, ref.end), measure),
        quantity: measure.text,
      })
      continue
    }
    if (ingredients.has(id)) continue
    const matches = amounts.filter(amount => amount.ingredientIndex === id)
    // Multiple spans can represent alternate units or separate portions. Never add them.
    ingredients.set(id, matches.length === 1 ? matches[0].portionText : null)
  }
  return { accessibleText: accessibleText + tail, content, ingredients, writtenIngredients }
}

const SHOPPING_ITEM_LABEL = {
  singular: "shopping item",
  plural: "shopping items",
}

interface RecipeDetailPageProps {
  recipeId: string
  returnSource?: RecipeDetailSource | null
}

interface RecipeDetailContentProps {
  recipe: Recipe
  optionsButtonRef?: React.RefObject<HTMLButtonElement | null>
  shoppingButtonRef?: Ref<HTMLButtonElement>
  returnLabel?: string
  lastMade?: string | null
  timesMade?: number
  onBack: () => void
  onDelete: () => void
  onEdit: () => void
  onFavorite: () => void
  onMarkMade: () => Promise<boolean>
  onAddToPlan: () => void
  onAddToShopping: (selectedYield: number) => void
  onShare: () => void
  isDeleting?: boolean
  isFavoritePending?: boolean
  isMarkingMade?: boolean
  isAddingToShopping?: boolean
}

const RECIPE_RETURN_LABELS: Record<RecipeDetailSource, string> = {
  planner: "Back to planner",
  recipes: "Back to recipes",
  journal: "Back to journal",
  shopping: "Back to shopping",
  dashboard: "Back to dashboard",
}

function RecipeDetailState({
  title,
  message,
  onBack,
  returnLabel,
  onRetry,
}: {
  title: string
  message: string
  onBack: () => void
  returnLabel: string
  onRetry?: () => void
}) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="max-w-md rounded-3xl border bg-card p-8 text-center shadow-sm">
        <UtensilsCrossed className="mx-auto mb-4 h-10 w-10 text-primary/50" />
        <h1 className="font-display text-3xl font-bold text-primary">
          {title}
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          {message}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button type="button" variant="outline" onClick={onBack}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            {returnLabel}
          </Button>
          {onRetry ? (
            <Button type="button" onClick={onRetry}>
              Try again
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function RecipeDetailLoading() {
  return (
    <div
      className="mx-auto w-full max-w-7xl animate-pulse px-4 py-5 sm:px-6 lg:px-8"
      aria-label="Loading recipe"
    >
      <div className="mb-5 h-10 w-36 rounded-full bg-stone-100" />
      <div className="grid gap-7 lg:grid-cols-2 lg:items-center">
        <div className="aspect-[4/3] rounded-3xl bg-stone-100" />
        <div className="space-y-4">
          <div className="h-8 w-24 rounded-full bg-stone-100" />
          <div className="h-14 w-4/5 rounded-2xl bg-stone-100" />
          <div className="h-5 w-3/5 rounded bg-stone-100" />
          <div className="h-11 w-full rounded-2xl bg-stone-100" />
        </div>
      </div>
    </div>
  )
}

export function RecipeDetailContent({
  recipe,
  optionsButtonRef,
  shoppingButtonRef,
  returnLabel = RECIPE_RETURN_LABELS.recipes,
  lastMade,
  timesMade = 0,
  onBack,
  onDelete,
  onEdit,
  onFavorite,
  onMarkMade,
  onAddToPlan,
  onAddToShopping,
  onShare,
  isDeleting = false,
  isFavoritePending = false,
  isMarkingMade = false,
  isAddingToShopping = false,
}: RecipeDetailContentProps) {
  const scalingBasis = getScalingBasis(recipe.yield_metadata, recipe.servings)
  const [servings, setServings] = useState(scalingBasis)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [justCooked, setJustCooked] = useState(false)
  async function recordMeal() {
    const saved = await onMarkMade()
    if (saved) setJustCooked(true)
    return saved
  }
  const [auditOpen, setAuditOpen] = useState(false)
  const [copyStatus, setCopyStatus] = useState("")
  const [copyFallback, setCopyFallback] = useState<string | null>(null)
  const copyTextRef = useRef<HTMLTextAreaElement>(null)
  const localOptionsRef = useRef<HTMLButtonElement>(null)
  const menuTrigger = optionsButtonRef ?? localOptionsRef
  const menuContent = useRef<HTMLDivElement>(null)
  const pendingDialog = useRef<(() => void) | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [checklist, setChecklist] = useState(false)
  const [compact, setCompact] = useState(false)
  const restoreMenuFocus = (event: Event) => {
    event.preventDefault()
    menuTrigger.current?.focus({ preventScroll: true })
  }
  const openFromMenu = (action: () => void) => {
    // Let the menu release its keyboard layer before opening the dialog.
    pendingDialog.current = action
  }
  const copyInFlight = useRef<"active" | "superseded" | null>(null)
  const handleCopy = async () => {
    if (copyInFlight.current) return
    copyInFlight.current = "active"
    setCopyStatus("Copying…")
    const text = recipePlainText(recipe, servings)
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable")
      await navigator.clipboard.writeText(text)
      setCopyStatus("Recipe copied")
    } catch {
      // A delayed clipboard denial must not interrupt a newer action.
      if (copyInFlight.current !== "active" || document.querySelector('[aria-modal="true"]')) {
        setCopyStatus("Copy failed. Choose Copy recipe to try again.")
        return
      }
      setCopyStatus("Copy unavailable. Select and copy the recipe below.")
      if (menuContent.current) openFromMenu(() => setCopyFallback(text))
      else setCopyFallback(text)
    } finally {
      copyInFlight.current = null
    }
  }
  const [scaleError, setScaleError] = useState<string | null>(null)
  const [currentStep, setCurrentStep] = useState<number | null>(null)
  const [activeSection, setActiveSection] = useState("ingredients")
  const desktop = useIsDesktop()
  const notes = normalizeRecipeNotes(recipe.notes)
  const hasNotes = notes.length > 0
  const [panel, setPanel] = useState("ingredients")
  useEffect(() => {
    const followHash = () => {
      const id = window.location.hash.slice(1)
      if (id === "ingredients" || id === "instructions") {
        setPanel(id)
        setActiveSection(id)
      }
    }
    followHash()
    window.addEventListener("hashchange", followHash)
    return () => window.removeEventListener("hashchange", followHash)
  }, [])
  const articleRef = useRef<HTMLElement>(null)
  const sectionNavRef = useRef<HTMLElement>(null)
  const jumpScrollPositionRef = useRef<number | null>(null)

  useEffect(() => {
    let frame = 0
    const updateSection = () => {
      frame = 0
      const title = articleRef.current?.querySelector("h1")
      setCompact(!!title && title.getBoundingClientRect().bottom <= 56)
      // A short section can be visible without reaching the reading line.
      // Keep its explicit jump indication until the reader actually scrolls.
      if (jumpScrollPositionRef.current !== null) {
        if (Math.abs(window.scrollY - jumpScrollPositionRef.current) < 1) return
        jumpScrollPositionRef.current = null
      }
      const nav = sectionNavRef.current
      const article = articleRef.current
      if (!nav || !article) return
      const readingLine = nav.getBoundingClientRect().bottom + 16
      const visibleSections = desktop ? ["ingredients", "instructions"] : [panel]
      if (hasNotes) visibleSections.push("notes")
      const sections = visibleSections.flatMap(
        (id) => {
          const element = article.querySelector<HTMLElement>(`#${id}`)
          return element ? [{ id, rect: element.getBoundingClientRect() }] : []
        }
      )
      const reached = sections.filter(({ rect }) => rect.top <= readingLine)
      const last = sections.at(-1)
      const atBottom =
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >=
          document.documentElement.scrollHeight - 2

      setActiveSection((current) => {
        // Short final sections may never reach the sticky reading line.
        if (atBottom && last && last.rect.top < window.innerHeight)
          return last.id
        if (!reached.length) return visibleSections[0]
        const nearestTop = Math.max(...reached.map(({ rect }) => rect.top))
        const nearest = reached.filter(
          ({ rect }) => Math.abs(rect.top - nearestTop) < 2
        )
        // Desktop columns share a heading row; keep the chosen column while
        // it still contains the reading line, then follow the remaining one.
        const reading = nearest.filter(({ rect }) => rect.bottom > readingLine)
        const candidates = reading.length ? reading : nearest
        return (
          candidates.find(({ id }) => id === current)?.id ?? candidates[0].id
        )
      })
    }
    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(updateSection)
    }
    const handleResize = () => {
      jumpScrollPositionRef.current = null
      scheduleUpdate()
    }
    window.addEventListener("scroll", scheduleUpdate, { passive: true })
    window.addEventListener("resize", handleResize)
    articleRef.current?.addEventListener("toggle", scheduleUpdate, true)
    const article = articleRef.current
    scheduleUpdate()
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener("scroll", scheduleUpdate)
      window.removeEventListener("resize", handleResize)
      article?.removeEventListener("toggle", scheduleUpdate, true)
    }
  }, [desktop, hasNotes, panel])
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null)
  const isOriginalYield = servings === scalingBasis
  const authoredYield = getAuthoredYieldText(
    recipe.yield_metadata,
    recipe.servings
  )
  const selectedYieldLabel = getSelectedYieldText(
    recipe.yield_metadata,
    recipe.servings,
    servings
  )
  const selectYield = (nextYield: number) => {
    try {
      assertRecipeScalingFeasible(
        flattenRecipeIngredients(recipe.ingredientSections).flatMap(item => {
          const projected = readingIngredient(item).ingredient
          return projected === item ? [item] : [item, projected]
        }),
        scalingBasis,
        nextYield
      )
      setServings(nextYield)
      setScaleError(null)
    } catch (error) {
      setScaleError(
        getErrorMessage(error, "The selected yield cannot be scaled safely")
      )
    }
  }

  const handleSectionNavigation = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()

    const hash = event.currentTarget.getAttribute("href")
    if (!hash?.startsWith("#")) return
    const id = hash.slice(1)
    // Reveal the target before measuring it or moving keyboard focus.
    flushSync(() => {
      if (id !== "notes") setPanel(id)
      setActiveSection(id)
    })

    const section = document.getElementById(id)
    if (section instanceof HTMLDetailsElement) section.open = true
    if (section && typeof section.scrollIntoView === "function") {
      if (desktop || id === "notes") {
        section.scrollIntoView({ block: "start" })
      } else {
        const row = articleRef.current?.querySelector(".detail-serving-row")
        const nav = sectionNavRef.current
        if (row && nav && row.getBoundingClientRect().top < nav.getBoundingClientRect().bottom) {
          row.scrollIntoView({ block: "start" })
        }
      }
    }

    section?.focus({ preventScroll: true })
    jumpScrollPositionRef.current = window.scrollY

    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}${hash}`
    )
  }
  const highlightedSection = desktop || activeSection === "notes" ? activeSection : panel
  const recipeImageUrl = getRecipeImageUrl(recipe.image_url)
  const photo = recipeImageUrl && failedImageUrl !== recipeImageUrl ? (
    <Image
      src={recipeImageUrl}
      alt={`${recipe.name} recipe`}
      fill
      priority
      sizes="(max-width: 767px) 100vw, 420px"
      className="object-cover"
      unoptimized={!recipeImageUrl.includes("supabase.co")}
      onError={() => setFailedImageUrl(recipeImageUrl)}
    />
  ) : null
  const ingredientGroups = recipe.ingredientSections
  const ingredientCount = ingredientGroups.reduce(
    (count, group) => count + group.ingredients.length,
    0
  )
  const { ingredientSections, instructionSections } = recipe
  const analyzed = useMemo(
    () => analyzeRecipeInstructions({ ingredientSections, instructionSections }),
    [ingredientSections, instructionSections]
  )
  const instructionGroups = useMemo(
    () => analyzed.map(({ label, steps }) => ({
      label,
      steps: steps.map(step => ({
        label,
        text: step.text,
        ...renderInstruction(step, scalingBasis, servings),
      })),
    })),
    [analyzed, scalingBasis, servings]
  )
  const timeChips = [
    { label: "Prep", value: formatRecipeTime(recipe.prep_time_minutes) },
    { label: "Cook", value: formatRecipeTime(recipe.cook_time_minutes) },
    { label: "Total", value: formatRecipeTime(recipe.total_time_minutes) },
  ].filter((chip) => !!chip.value)

  const [checked, setChecked] = useState<Set<string>>(new Set())
  function renderIngredients(portions?: Map<number, string | null>) {
    const IngredientRow = checklist && !portions ? "label" : "div"
    let occurrence = 0
    return ingredientGroups.length ? (
      ingredientGroups.map((group, groupIndex) => (
        <section
          key={groupIndex}
          className="detail-ingredient-group"
          data-ingredient-group={group.label || ""}
        >
          {!portions && group.label ? <h3>{group.label}</h3> : null}
          <ul>
            {group.ingredients.map((ingredient, index) => {
              const id = occurrence++
              if (portions && !portions.has(id)) return null
              const amount = portions?.get(id)
              const itemKey = groupIndex + ":" + index
              const alternatives = readingAlternatives(ingredient)
              const modifier = readingModifier(ingredient)
              const reading = readingIngredient(ingredient)
              const citrus = reading.citrus
              const formattedQuantity = readingQuantity(
                reading.ingredient,
                scalingBasis,
                servings
              )
              const quantity = amount ?? formattedQuantity.text
              const itemName = citrus ? `${citrus.fruit} (${citrus.part})` : eggName(reading.ingredient.item, formattedQuantity)
              return (
                <li key={index}>
                  <IngredientRow>
                    {checklist && !portions && (
                      <input
                        type="checkbox"
                        className="recipe-detail-print-hidden"
                        checked={checked.has(itemKey)}
                        onChange={() => setChecked(previous => {
                          const next = new Set(previous)
                          if (next.has(itemKey)) next.delete(itemKey)
                          else next.add(itemKey)
                          return next
                        })}
                      />
                    )}
                    <span className="detail-amount">
                      {reading.upperBound ? <small>Up to</small> :
                        portions && !amount && formattedQuantity.exact && /\d|[¼-¾⅐-⅞]/.test(quantity) && <small>Total</small>}
                      {quantity}
                      {!amount && formattedQuantity.hardToMeasure ? (
                        <small>hard to measure</small>
                      ) : null}
                    </span>
                    <span className="detail-ingredient-name">
                      {itemName}
                      {formattedQuantity.sourceConflict && (
                        <small className="block">
                          Check amount. Original recipe says {formattedQuantity.sourceConflict} before scaling.
                        </small>
                      )}
                      {"eggHint" in formattedQuantity && formattedQuantity.eggHint && (
                        <small className="block">{formattedQuantity.eggHint}</small>
                      )}
                      {modifier ? (
                        <span className="detail-preparation">
                          , {modifier}
                        </span>
                      ) : null}
                      {alternatives?.length ? (
                        <span className="detail-alternatives">
                          or {alternatives.join(" or ")}
                        </span>
                      ) : null}
                    </span>
                  </IngredientRow>
                </li>
              )
            })}
          </ul>
        </section>
      ))
    ) : (
      <p>No ingredients available.</p>
    )

  }
  const ingredientList = renderIngredients()

  let instructionNumber = 0

  return (
    <article
      ref={articleRef}
      className="recipe-detail-page recipe-reading"
      data-compact={compact}
      data-panel={panel}
      data-testid="recipe-detail-page"
    >
      <div className="recipe-detail-print-hidden detail-return">
        <Button
          type="button"
          variant="ghost"
          onClick={onBack}
          aria-label={returnLabel}
        >
          <ArrowLeft className="h-5 w-5" />
          <span>{returnLabel}</span>
        </Button>
        <span className="detail-compact-title" aria-hidden="true">
          {compact ? recipe.name : null}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onFavorite}
          disabled={isFavoritePending}
          aria-pressed={!!recipe.favorite}
          aria-label={
            recipe.favorite ? "Remove from favorites" : "Add to favorites"
          }
        >
          {isFavoritePending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Heart
              className="h-5 w-5"
              fill={recipe.favorite ? "currentColor" : "none"}
            />
          )}
        </Button>
        <DropdownMenu onOpenChange={(open) => {
          if (open && copyInFlight.current) copyInFlight.current = "superseded"
        }}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="More"
              ref={menuTrigger}
            >
              <MoreHorizontal className="h-5 w-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            ref={menuContent}
            align="end"
            className="w-60 rounded-2xl p-2 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:gap-3"
            onCloseAutoFocus={(event) => {
              const open = pendingDialog.current
              if (!open) return
              pendingDialog.current = null
              restoreMenuFocus(event)
              open()
            }}
          >
            <DropdownMenuItem onSelect={() => openFromMenu(onEdit)}>
              <Pencil /> Edit recipe
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={handleCopy} disabled={copyStatus === "Copying…"}>
              <Copy /> Copy recipe
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openFromMenu(() => setFeedbackOpen(true))}>
              <ChefHat /> Cooking feedback
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openFromMenu(() => setAuditOpen(true))}>
              <ListChecks /> Request recipe audit
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openFromMenu(onShare)}>
              <Share2 /> Share
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => openFromMenu(() => setDetailsOpen(true))}>
              <Info /> Recipe details
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setChecklist(value => !value)}>
              <ListChecks /> {checklist ? "Hide checklist" : "Show checklist"}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void recordMeal()} disabled={isMarkingMade}>
              {isMarkingMade ? <Loader2 className="animate-spin" /> : <Check />} Mark made
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => openFromMenu(onDelete)}
              disabled={isDeleting}
            >
              <Trash2 /> Delete recipe
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {feedbackOpen && <CookingFeedback recipe={recipe} restoreFocus={restoreMenuFocus}
        close={() => { setFeedbackOpen(false); setJustCooked(false) }} />}
      {auditOpen && <RecipeAuditDialog key={recipe.id} recipe={recipe}
        close={() => setAuditOpen(false)} restoreFocus={restoreMenuFocus} />}
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto" onCloseAutoFocus={restoreMenuFocus}>
          <DialogTitle>Recipe details</DialogTitle>
          <DialogDescription>{recipe.name}</DialogDescription>
          <div className="space-y-2 text-sm">
            {recipe.tags?.length ? <p>{recipe.tags.join(" · ")}</p> : null}
            <p>Original yield: {authoredYield}</p>
            {timeChips.map((chip) => (
              <p key={chip.label}>
                {chip.label} {chip.value}
              </p>
            ))}
            <p>
              {timesMade > 0
                ? `Made ${timesMade} time${timesMade === 1 ? "" : "s"}${lastMade ? ` · Last ${new Date(lastMade).toLocaleDateString()}` : ""}`
                : "Not made yet"}
            </p>
            {recipeImageUrl && failedImageUrl !== recipeImageUrl ? (
              <a href={recipeImageUrl} target="_blank" rel="noreferrer">
                View recipe photo
              </a>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
      <div className="detail-editorial-header">
        <header className="detail-heading">
          <div className="detail-title">
            <p className="detail-eyebrow">
              {[
                recipe.category,
                ...(recipe.tags ?? []).slice(0, 2),
                recipe.total_time_minutes != null
                  ? `${formatRecipeTime(recipe.total_time_minutes)} total`
                  : null,
              ].filter(Boolean).join(" · ")}
            </p>
            <h1 tabIndex={-1}>{recipe.name}</h1>
            {justCooked && <Button variant="outline" onClick={() => setFeedbackOpen(true)}>Add cooking feedback</Button>}
            <RecipeCookingGuide
              photo={photo}
              selectedStep={currentStep}
              title={recipe.name}
              progressKey={["rg-cook", recipe.user_id, recipe.id, recipe.updated_at].join(":")}
              yieldLabel={selectedYieldLabel}
              servings={servings}
              onRestoreYield={selectYield}
              checklist={checklist}
              checked={checked}
              onRestoreChecklist={(enabled, items) => {
                setChecklist(enabled)
                setChecked(new Set(items))
              }}
              steps={instructionGroups.flatMap(group => group.steps)}
              ingredients={ingredientList}
              renderIngredients={renderIngredients}
              onStepChange={setCurrentStep}
              pending={isMarkingMade}
              onFinish={recordMeal}
            />
          </div>
          {recipeImageUrl && failedImageUrl !== recipeImageUrl ? (
            <a
              className="detail-photo recipe-detail-print-hidden"
              href={recipeImageUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="View recipe photo"
            >
              {photo}
            </a>
          ) : (
            <div className="detail-photo detail-photo-empty">
              <span>No photo saved</span>
            </div>
          )}
        </header>

        <p role="status" className="detail-copy-status">
          {copyStatus}
        </p>
        <Dialog
          open={copyFallback !== null}
          onOpenChange={(open) => {
            if (!open) setCopyFallback(null)
          }}
        >
          <DialogContent onCloseAutoFocus={restoreMenuFocus}>
            <DialogTitle>Copy recipe</DialogTitle>
            <DialogDescription>
              Clipboard access failed. Select the text and use Copy.
            </DialogDescription>
            <Textarea
              ref={copyTextRef}
              aria-label="Recipe text to copy"
              value={copyFallback ?? ""}
              readOnly
              className="min-h-64 !text-base"
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                copyTextRef.current?.focus()
                copyTextRef.current?.select()
              }}
            >
              Select all
            </Button>
          </DialogContent>
        </Dialog>
        <div className="detail-tools">
          <div className="detail-primary-actions recipe-detail-print-hidden">
            <Button
              type="button"
              onClick={(event) => {
                event.currentTarget.focus()
                onAddToShopping(servings)
              }}
              disabled={isAddingToShopping}
              aria-label="Add to Shopping List"
              ref={shoppingButtonRef}
            >
              {isAddingToShopping ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShoppingCart className="h-4 w-4" />
              )}
              Shopping list
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={(event) => {
                event.currentTarget.focus()
                onAddToPlan()
              }}
            >
              <CalendarPlus className="h-4 w-4" />
              Add to plan
            </Button>
          </div>
        </div>
      </div>
      {scaleError ? (
        <p
          className="recipe-detail-print-hidden detail-scale-error"
          role="alert"
        >
          {scaleError}
        </p>
      ) : null}

      <nav
        ref={sectionNavRef}
        className="detail-section-nav recipe-detail-print-hidden"
        aria-label="Recipe sections"
      >
        <a
          href="#ingredients"
          onClick={handleSectionNavigation}
          aria-current={
            highlightedSection === "ingredients" ? "location" : undefined
          }
        >
          Ingredients <small aria-hidden="true">{ingredientCount}</small>
        </a>
        <a
          href="#instructions"
          onClick={handleSectionNavigation}
          aria-current={
            highlightedSection === "instructions" ? "location" : undefined
          }
        >
          Instructions{" "}
          <small aria-hidden="true">
            {instructionGroups.reduce(
              (count, group) => count + group.steps.length,
              0
            )}
          </small>
        </a>
        {notes.length ? (
          <a
            href="#notes"
            onClick={handleSectionNavigation}
            aria-current={activeSection === "notes" ? "location" : undefined}
          >
            Notes
          </a>
        ) : null}
      </nav>
      <div className="detail-serving-row">
        <div
          role="group"
          className="detail-yield-control recipe-detail-print-hidden"
          aria-label="Adjust yield"
        >
          <button
            type="button"
            onClick={() => selectYield(Math.max(1, servings - 1))}
            disabled={servings <= 1}
            aria-label="Decrease yield"
          >
            <Minus className="h-4 w-4" />
          </button>
          <output aria-live="polite">{selectedYieldLabel}</output>
          <button
            type="button"
            onClick={() => selectYield(Math.min(100, servings + 1))}
            disabled={servings >= 100}
            aria-label="Increase yield"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        <span className="recipe-detail-print-only hidden">
          {selectedYieldLabel}
        </span>
        {!isOriginalYield ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => selectYield(scalingBasis)}
            className="recipe-detail-print-hidden detail-reset"
          >
            Reset to {authoredYield}
          </Button>
        ) : null}
      </div>
      <div className="detail-cooking-layout">
        <section
          id="ingredients"
          tabIndex={-1}
          aria-labelledby="ingredients-heading"
        >
          <h2 id="ingredients-heading">Ingredients</h2>
          {!isOriginalYield ? (
            <p className="detail-scale-note" role="status">
              Scaled to {selectedYieldLabel} · original {authoredYield}
            </p>
          ) : null}
          {ingredientList}
        </section>
        <section
          id="instructions"
          tabIndex={-1}
          aria-labelledby="instructions-heading"
        >
          <h2 id="instructions-heading">Instructions</h2>
          {instructionGroups.length > 0 && (
            <p className="detail-step-hint recipe-detail-print-hidden">
              Tap a step to keep your place. Tap again to clear.
            </p>
          )}
          {instructionGroups.length ? (
            instructionGroups.map((group, groupIndex) => {
              const start = instructionNumber + 1
              instructionNumber += group.steps.length
              return (
                <section key={groupIndex} className="detail-instruction-group">
                  {group.label ? <h3>{group.label}</h3> : null}
                  <ol start={start}>
                    {group.steps.map((step, stepIndex) => {
                      const number = start + stepIndex
                      const selected = currentStep === number
                      return (
                        <li key={number} value={number}>
                          <button
                            type="button"
                            className="detail-step"
                            aria-label={`Step ${number} ${step.accessibleText}`}
                            aria-pressed={selected}
                            onClick={() => setCurrentStep(selected ? null : number)}
                          >
                            <span className="detail-step-number">{number}</span>
                            <span className="detail-step-text">{step.content}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ol>
                </section>
              )
            })
          ) : (
            <p>No instructions available.</p>
          )}
        </section>
      </div>
      <div className="detail-supplementary">
        <details id="notes" className="detail-notes" tabIndex={-1}>
          <summary>
            <h2 id="notes-heading">Notes</h2>
            <span>{notes.length}</span>
            <ChevronDown aria-hidden="true" />
          </summary>
          {notes.length ? (
            <ul>
              {notes.map((note, index) => (
                <li key={index}>{note}</li>
              ))}
            </ul>
          ) : (
            <p className="detail-empty">No notes saved.</p>
          )}
        </details>
        <RecipeSource key={recipe.id} recipe={recipe} />
        <section className="detail-tags" aria-labelledby="tags-heading">
          <h2 id="tags-heading">Tags</h2>
          {recipe.tags?.length ? (
            <ul>
              {recipe.tags.map((tag, index) => (
                <li key={index}>{tag}</li>
              ))}
            </ul>
          ) : (
            <p className="detail-empty">No tags saved.</p>
          )}
        </section>
      </div>
    </article>
  )
}

export function RecipeDetailPage({
  recipeId,
  returnSource = null,
}: RecipeDetailPageProps) {
  const router = useRouter()
  const recipeQuery = useRecipe(recipeId)
  const { data: categories } = useCategories()
  const { data: historyStats } = useRecipeHistoryStats()
  const toggleFavorite = useToggleFavorite()
  const deleteRecipe = useDeleteRecipe()
  const markAsMade = useMarkRecipeAsMade()
  const unmarkAsMade = useUnmarkRecipeAsMade()
  const addToShopping = useAddToShoppingList()
  const { show: showToast } = useUndoToast()
  const [isEditOpen, setIsEditOpen] = useState(false)
  const [isShareOpen, setIsShareOpen] = useState(false)
  const [isAddToPlanOpen, setIsAddToPlanOpen] = useState(false)
  const [shoppingYield, setShoppingYield] = useState<number | null>(null)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const dialogReturnFocusRef = useRef<HTMLElement | null>(null)
  const optionsButtonRef = useRef<HTMLButtonElement>(null)
  const shoppingButtonRef = useRef<HTMLButtonElement>(null)
  const rememberDialogFocus = () => {
    dialogReturnFocusRef.current = document.activeElement as HTMLElement | null
  }
  const focusDialogTrigger = () => {
    const target = dialogReturnFocusRef.current
    const currentTarget = target?.isConnected
      ? target
      : target?.getAttribute("aria-label") === "More"
        ? optionsButtonRef.current
        : target?.getAttribute("aria-label") === "Add to Shopping List"
          ? shoppingButtonRef.current
          : null
    currentTarget?.focus({ preventScroll: true })
  }
  const restoreDialogFocus = () => {
    window.setTimeout(focusDialogTrigger, 0)
  }
  const returnLabel = RECIPE_RETURN_LABELS[returnSource ?? "recipes"]
  const statsMap = useMemo(
    () => getRecipeStatsMap(historyStats),
    [historyStats]
  )
  const stats = statsMap.get(recipeId)

  const handleReturn = () => {
    returnFromRecipeDetail(router, returnSource)
  }

  const handleFavorite = async () => {
    const recipe = recipeQuery.data
    if (!recipe) return

    try {
      await toggleFavorite.mutateAsync({
        id: recipe.id,
        favorite: !!recipe.favorite,
      })
    } catch (error) {
      showToast({
        message: getErrorMessage(error, "Failed to update favorite"),
      })
    }
  }

  const handleMarkMade = async () => {
    const recipe = recipeQuery.data
    if (!recipe || markAsMade.isPending) return false

    try {
      const entry = await markAsMade.mutateAsync(recipe.id)
      showToast({
        message: `"${recipe.name}" marked as made`,
        onUndo: () => unmarkAsMade.mutate(entry, {
          onError: error => showToast({ message: getErrorMessage(error, "Could not undo this meal") }),
        }),
        onExpire: () => undefined,
      })
      return true
    } catch (error) {
      showToast({
        message: getErrorMessage(error, "Failed to mark recipe as made"),
      })
      return false
    }
  }

  const handleAddToShopping = async (selections: ShoppingRecipeSelection[]) => {
    const recipe = recipeQuery.data
    if (!recipe) return

    try {
      const result = await addToShopping.mutateAsync({
        recipeIds: selections.map((selection) => selection.recipeId),
        selections,
      })
      showToast({
        message: formatShoppingAddMessage(result, {
          sourceName: recipe.name,
          itemLabel: SHOPPING_ITEM_LABEL,
          zeroMessage: `All shopping items from "${recipe.name}" are already on the shopping list`,
        }),
      })
    } catch (error) {
      showToast({
        message: getErrorMessage(
          error,
          "Failed to add ingredients to shopping list"
        ),
      })
      throw error
    }
  }

  const handleDelete = async () => {
    const recipe = recipeQuery.data
    if (!recipe) return

    try {
      await deleteRecipe.mutateAsync(recipe.id)
      setShowDeleteConfirm(false)
      showToast({ message: `"${recipe.name}" deleted` })
      handleReturn()
    } catch (error) {
      showToast({
        message: getErrorMessage(error, `Failed to delete "${recipe.name}"`),
        duration: 4000,
      })
    }
  }

  const errorCode = (recipeQuery.error as { code?: string } | null)?.code
  const isMissing = recipeQuery.isSuccess && !recipeQuery.data

  return (
    <>
      <div className="recipe-detail-scroll min-w-0 overflow-x-clip scroll-smooth">
        {recipeQuery.isLoading ? <RecipeDetailLoading /> : null}
        {recipeQuery.isError ? (
          <RecipeDetailState
            title={
              errorCode === "PGRST116"
                ? "Recipe not found"
                : "Couldn’t load recipe"
            }
            message={
              errorCode === "PGRST116"
                ? "This recipe may have been removed or is not available to this account."
                : "Something went wrong while loading this recipe."
            }
            onBack={handleReturn}
            returnLabel={returnLabel}
            onRetry={() => void recipeQuery.refetch()}
          />
        ) : null}
        {isMissing ? (
          <RecipeDetailState
            title="Recipe not found"
            message="This recipe may have been removed or is not available to this account."
            onBack={handleReturn}
            returnLabel={returnLabel}
          />
        ) : null}
        {recipeQuery.data ? (
          <RecipeDetailContent
            optionsButtonRef={optionsButtonRef}
            shoppingButtonRef={shoppingButtonRef}
            key={`${recipeQuery.data.id}:${recipeQuery.data.updated_at ?? ""}`}
            recipe={recipeQuery.data}
            returnLabel={returnLabel}
            lastMade={stats?.lastMade ?? null}
            timesMade={stats?.timesMade ?? 0}
            onBack={handleReturn}
            onDelete={() => {
              rememberDialogFocus()
              setShowDeleteConfirm(true)
            }}
            onEdit={() => {
              rememberDialogFocus()
              setIsEditOpen(true)
            }}
            onFavorite={() => void handleFavorite()}
            onMarkMade={handleMarkMade}
            onAddToPlan={() => {
              rememberDialogFocus()
              setIsAddToPlanOpen(true)
            }}
            onAddToShopping={(selectedYield) => {
              rememberDialogFocus()
              setShoppingYield(selectedYield)
            }}
            onShare={() => {
              rememberDialogFocus()
              setIsShareOpen(true)
            }}
            isDeleting={deleteRecipe.isPending}
            isFavoritePending={toggleFavorite.isPending}
            isMarkingMade={markAsMade.isPending}
            isAddingToShopping={addToShopping.isPending}
          />
        ) : null}
      </div>

      <ShoppingSelectionDialog
        open={shoppingYield !== null}
        onOpenChange={(open) => {
          if (!open && !addToShopping.isPending) setShoppingYield(null)
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          focusDialogTrigger()
        }}
        recipes={recipeQuery.data ? [recipeQuery.data] : []}
        defaultScale={
          recipeQuery.data && shoppingYield !== null
            ? shoppingYield /
              getScalingBasis(
                recipeQuery.data.yield_metadata,
                recipeQuery.data.servings
              )
            : 1
        }
        onSubmit={handleAddToShopping}
      />
      <RecipeDialog
        open={isEditOpen}
        onOpenChange={(open) => {
          setIsEditOpen(open)
          if (!open) restoreDialogFocus()
        }}
        recipeId={recipeId}
        categories={categories || []}
      />
      <ShareRecipeDialog
        open={isShareOpen}
        onOpenChange={(open) => {
          setIsShareOpen(open)
          if (!open) restoreDialogFocus()
        }}
        recipeId={recipeId}
      />
      <AddToPlanDialog
        open={isAddToPlanOpen}
        onOpenChange={(open) => {
          setIsAddToPlanOpen(open)
          if (!open) restoreDialogFocus()
        }}
        recipeId={recipeId}
      />

      <AlertDialog
        open={showDeleteConfirm}
        onOpenChange={(open) => {
          setShowDeleteConfirm(open)
          if (!open) restoreDialogFocus()
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Recipe</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &quot;{recipeQuery.data?.name}
              &quot;? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteRecipe.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDelete()}
              disabled={deleteRecipe.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteRecipe.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting...
                </>
              ) : (
                "Delete"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
