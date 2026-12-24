import { useState } from "react"
import { useRecipeSource } from "@/hooks/use-recipe-source"
import type { Recipe } from "@/types/database"

export function RecipeSource({ recipe }: { recipe: Recipe }) {
  const [open, setOpen] = useState(false)
  return <details className="detail-notes" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><h2>Import source</h2></summary>
    {open && <SourceContent recipe={recipe} />}
  </details>
}

function SourceContent({ recipe }: { recipe: Recipe }) {
  const { active, source } = useRecipeSource(recipe)
  if (!active || source.isPending) return <p>Loading source…</p>
  if (source.isError) return <button onClick={() => void source.refetch()}>Retry loading source</button>
  if (!source.data) return <p>No original import saved. Only the current recipe is available here.</p>
  return <>
    <p>Captured {new Date(source.data.capturedAt).toLocaleString()} before review edits.</p>
    <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-sm">{source.data.text}</pre>
  </>
}
