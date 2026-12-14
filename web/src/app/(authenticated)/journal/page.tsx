"use client"

import { useState } from "react"
import { KitchenJournal } from "@/components/recipes/kitchen-journal"
import Link from "next/link"
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react"
import { useRecipes } from "@/hooks/use-recipes"
import { useKitchenJournal } from "@/hooks/use-kitchen-journal"
import { useUserConfig } from "@/hooks/shared/user-config"
import { useLocalCalendarDate } from "@/hooks/use-local-calendar-date"
import { midnight } from "@/lib/kitchen-journal"
import { parseLocalDate } from "@/lib/planner-utils"
import { buildRecipeDetailHref } from "@/lib/recipe-detail-navigation"
import { getRecipeImageUrl } from "@/lib/supabase/storage"
import { DashboardMealImage } from "@/components/dashboard/dashboard-meal-image"
import { Button } from "@/components/ui/button"

const monthName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" })
const fullDay = new Intl.DateTimeFormat("en-US", { dateStyle: "full" })
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short" })

export default function JournalPage() {
  const local = useLocalCalendarDate()
  const today = local ? parseLocalDate(local) : new Date()
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const start = new Date(today.getFullYear(), today.getMonth() + offset, 1)
  const last = new Date(start.getFullYear(), start.getMonth() + 1, 0)
  const config = useUserConfig()
  const recipes = useRecipes()
  const first = config.data?.week_start_day ?? 1
  // The existing seven-week query covers the entire month ending at this date.
  const history = useKitchenJournal(offset ? last : today, first, !!local && config.isSuccess)
  const queries = [config, recipes, history]
  function turn(delta: number) {
    setOffset(offset + delta)
    setSelected(null)
  }
  if (queries.some(q => q.isError)) return <div role="alert">Couldn’t load your journal. <Button onClick={() => queries.forEach(q => { if (q.isError) void q.refetch() })}>Retry</Button></div>
  if (!local || !history.data || !recipes.data) return <p role="status">Opening your journal…</p>
  const byId = new Map(recipes.data.map(r => [r.id, r]))
  const meals = history.data.flatMap(w => w.items).filter(m => new Date(m.at) >= start)
  const days = Array.from({length: last.getDate()}, (_, i) => midnight(start, i))
  const leading = (start.getDay() - first + 7) % 7
  const active = selected && selected <= days.length ? selected : null
  const visible = active ? meals.filter(m => new Date(m.at).getDate() === selected) : meals
  const stats = [
    [meals.length, "Meals"],
    [new Set(meals.map(m => m.recipe).filter(Boolean)).size, "Recipes"],
    [new Set(meals.map(m => new Date(m.at).getDate())).size, "Days cooked"],
  ]
  return <div className="mx-auto max-w-6xl space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-x-4"><h1 className="text-4xl tracking-tight sm:text-5xl" style={{fontFamily:"var(--font-playfair)"}}>Kitchen Journal</h1>
      <KitchenJournal label="Last seven weeks" onRecipe={r => window.location.assign(buildRecipeDetailHref(r.id, "journal"))} />
    </div>
    <div className="grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
      <section aria-label="Cooking calendar" className="rounded-3xl sm:border sm:bg-white sm:p-6">
        <div className="mb-4 flex items-center gap-2">
          <h2 aria-live="polite" className="mr-auto text-xl tracking-tight sm:text-3xl" style={{fontFamily:"var(--font-playfair)"}}>{monthName.format(start)}</h2>
          <Button variant="outline" className="size-11 rounded-full p-0" aria-label="Previous month" onClick={() => turn(-1)}><ChevronLeft size={18}/></Button>
          <Button variant="outline" className="size-11 rounded-full p-0" aria-label="Next month" disabled={!offset} onClick={() => turn(1)}><ChevronRight size={18}/></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {days.slice(0,7).map(d => <span key={d.getDate()} className="pb-2 text-center text-xs">{weekday.format(midnight(d,-leading))}</span>)}
          {days.map(day => {
            const n = day.getDate()
            const items = meals.filter(m => new Date(m.at).getDate() === n)
            const src = items.map(m => getRecipeImageUrl(byId.get(m.recipe ?? "")?.image_url ?? null)).find(Boolean)
            const current = day.getTime() === midnight(today).getTime()
            return <button key={n} disabled={day > today} aria-current={current ? "date" : undefined} aria-pressed={selected === n}
              aria-label={`${fullDay.format(day)}, ${items.length} meals`} onClick={() => setSelected(n === selected ? null : n)}
              style={{gridColumnStart:n === 1 ? leading + 1 : undefined}}
              className={`relative aspect-[4/5] min-h-11 overflow-hidden rounded-xl text-xs disabled:opacity-40 aria-pressed:ring-2 aria-pressed:ring-primary aria-current:ring-2 aria-current:ring-orange-700 sm:aspect-square [&_img]:size-full [&_img]:object-cover ${items.length ? "bg-primary text-white" : "bg-[#f3f1e9]"}`}>
              {src && <DashboardMealImage src={src}/>}
              <span className="absolute left-1 top-1 grid size-6 place-items-center rounded-full bg-white/95 font-bold text-primary">{n}</span>
              {items.length > 0 && (!src || items.length > 1) && <span className="absolute bottom-0 right-0 rounded-tl-lg bg-primary px-1.5">{items.length}</span>}
            </button>
          })}
        </div>
      </section>
      <div className="space-y-5">
        <section className="rounded-3xl bg-gradient-to-br from-primary to-[#346449] p-5 text-white">
          <h2 className="flex items-center gap-2 font-medium"><Sparkles className="text-orange-200" size={19}/> {start.toLocaleString("en-US",{month:"long"})} in review</h2>
          <dl className="mt-5 grid grid-cols-3 divide-x divide-white/25 text-center">{stats.map(([value,label]) => <div key={label} className="flex flex-col-reverse"><dt className="text-xs">{label}</dt><dd className="text-4xl" style={{fontFamily:"var(--font-playfair)"}}>{value}</dd></div>)}</dl>
        </section>
        <section aria-live="polite">
          <div className="flex items-center justify-between"><h2 className="text-xl font-semibold">{active ? fullDay.format(days[active-1]) : "Meals this month"}</h2>
            {active && <Button variant="ghost" onClick={() => setSelected(null)}>Show all</Button>}</div>
          {!visible.length && <p className="py-4 text-sm text-muted-foreground">No meals recorded. Mark a recipe as made to see it here.</p>}
          <ul className="divide-y">{visible.map(m => {
            const r = byId.get(m.recipe ?? "")
            return <li key={m.id}>{r ? <Link className="flex items-center gap-3 py-3 hover:underline" href={buildRecipeDetailHref(r.id,"journal")}>
              <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted [&_img]:size-full [&_img]:object-cover"><DashboardMealImage src={getRecipeImageUrl(r.image_url)}/></span>
              <span className="min-w-0 flex-1 break-words font-medium"><time className="block text-xs text-muted-foreground" dateTime={m.at}>{weekday.format(new Date(m.at))} · {new Date(m.at).getDate()}</time>{r.name}</span><ChevronRight size={16}/>
            </Link> : <span className="block py-3">Recipe unavailable</span>}</li>
          })}</ul>
        </section>
      </div>
    </div>
  </div>
}
