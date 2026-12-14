"use client"

import Image from "next/image"
import { useState } from "react"
import { BookOpen, ChevronRight, Utensils } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { useUserConfig } from "@/hooks/shared/user-config"
import { useLocalCalendarDate } from "@/hooks/use-local-calendar-date"
import { parseLocalDate } from "@/lib/planner-utils"
import { useKitchenJournal } from "@/hooks/use-kitchen-journal"
import { useRecipes } from "@/hooks/use-recipes"
import { midnight } from "@/lib/kitchen-journal"
import { getRecipeImageUrl } from "@/lib/supabase/storage"
import type { Recipe } from "@/types/database"

const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" })
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" })

function Thumbnail({ path }: { path: Recipe["image_url"] }) {
  const url = getRecipeImageUrl(path)
  const [failed, setFailed] = useState(false)
  return (
    <span className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted text-muted-foreground">
      {url && !failed ? (
        <Image src={url} fill alt="" sizes="48px" className="object-cover"
          unoptimized={!url.includes("supabase.co")} onError={() => setFailed(true)} />
      ) : <Utensils size={18} aria-hidden />}
    </span>
  )
}

type JournalProps = { onRecipe: (recipe: Recipe) => void }

function JournalEntries({ onRecipe }: JournalProps) {
  const today = useLocalCalendarDate()
  const [selected, select] = useState(6)
  const config = useUserConfig()
  const recipes = useRecipes()
  const history = useKitchenJournal(today ? parseLocalDate(today) : new Date(), config.data?.week_start_day ?? 1, !!today && config.isSuccess)
  const queries = [config, recipes, history]
  if (queries.some(q => q.isError)) {
    return (
      <div role="alert" className="space-y-3 p-6 text-sm">
        <p>Couldn’t open your cooking history.</p>
        <Button variant="outline" onClick={() => queries.forEach(q => { if (q.isError) void q.refetch() })}>Retry</Button>
      </div>
    )
  }
  if (!history.data || !recipes.data) return <p role="status" className="p-6">Opening your journal…</p>

  const byId = new Map(recipes.data.map(recipe => [recipe.id, recipe]))
  const weeks = history.data
  const entries = weeks.flatMap(w => w.items)
  const dishes = new Set(entries.map(entry => entry.recipe).filter(Boolean)).size
  const days = new Set(entries.map(meal => midnight(new Date(meal.at)).getTime())).size
  const peak = Math.max(1, ...weeks.map(w => w.items.length))
  const week = weeks[selected]

  return (
    <>
      <div className="bg-primary/5 px-4 pb-4 pt-3 sm:px-6">
        <p className="mb-3 text-sm text-muted-foreground">
          <strong className="text-foreground">{entries.length} {entries.length === 1 ? "meal" : "meals"}</strong>
          {" · "}{dishes} {dishes === 1 ? "dish" : "dishes"}
          {" · "}{days} {days === 1 ? "day" : "days"} cooking
        </p>
        <div className="grid grid-cols-7 gap-0.5" role="group" aria-label="Choose a week">
          {weeks.map(({ start, items }, index) => (
            <button key={start.getTime()} aria-pressed={selected === index}
              aria-label={`Week of ${date.format(start)}, ${items.length} ${items.length === 1 ? "meal" : "meals"}`}
              onClick={() => select(index)}
              className="flex min-w-0 flex-col items-center gap-1 rounded-lg py-2 text-xs tabular-nums hover:bg-primary/10 aria-pressed:bg-primary aria-pressed:text-primary-foreground">
              <strong>{items.length}</strong>
              <span className="flex h-10 w-3 items-end" aria-hidden>
                <span className="w-full rounded-full bg-current" style={{ height: Math.max(2, 40 * items.length / peak), opacity: items.length ? 0.8 : 0.35 }} />
              </span>
              <span className="text-[11px] leading-4">{index === 6 ? "Now" : date.format(start)}</span>
            </button>
          ))}
        </div>
      </div>
      <section aria-live="polite" className="px-4 pb-5 pt-4 sm:px-6">
        <h3 className="mb-2 font-semibold">
          {selected === 6 ? "This week" : selected === 5 ? "Last week" : "Week of " + date.format(week.start)}
        </h3>
        {!week.items.length && <p className="py-4 text-sm text-muted-foreground">
          {entries.length ? "No meals recorded this week." : "Mark a recipe as made to see it here."}
        </p>}
        <ul className="divide-y">
          {week.items.map(meal => {
            const recipe = meal.recipe ? byId.get(meal.recipe) : undefined
            return (
              <li key={meal.id}>
                <button disabled={!recipe} onClick={() => recipe && onRecipe(recipe)}
                  className="flex w-full items-center gap-3 rounded-lg py-3 text-left enabled:hover:bg-muted">
                  <Thumbnail path={recipe?.image_url ?? null} />
                  <span className="min-w-0 flex-1">
                    <time dateTime={meal.at} className="block text-xs text-muted-foreground">{weekday.format(new Date(meal.at))}</time>
                    <span className="block break-words font-medium">{recipe?.name ?? "Recipe unavailable"}</span>
                  </span>
                  {recipe && <ChevronRight size={18} aria-hidden className="shrink-0 text-muted-foreground" />}
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    </>
  )
}

export function KitchenJournal({ onRecipe, label = "Kitchen Journal" }: JournalProps & { label?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-primary hover:underline">
        <BookOpen size={16} aria-hidden />{label}
      </DialogTrigger>
      <DialogContent className="block max-h-[88dvh] w-[calc(100%-1rem)] overflow-x-hidden rounded-2xl p-0 [&>button]:text-primary-foreground">
        <div className="bg-primary px-5 pb-5 pt-6 text-primary-foreground">
          <DialogTitle className="pr-10 text-2xl" style={{ fontFamily: "var(--font-playfair), Georgia, serif" }}>Kitchen Journal</DialogTitle>
          <DialogDescription className="mt-1 text-primary-foreground/90">Your last seven weeks of cooking</DialogDescription>
        </div>
        <JournalEntries onRecipe={recipe => { setOpen(false); onRecipe(recipe) }} />
      </DialogContent>
    </Dialog>
  )
}
