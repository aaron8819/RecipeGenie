import { useState } from "react"
import { useCookingEvents, useSaveCookingFeedback } from "@/hooks/use-cooking-feedback"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import type { Recipe } from "@/types/database"

export function CookingFeedback({ recipe, close, restoreFocus }: {
  recipe: Recipe
  close: () => void
  restoreFocus: (event: Event) => void
}) {
  const events = useCookingEvents(recipe)
  const save = useSaveCookingFeedback(recipe)
  const [draft, setDraft] = useState<{ id: number; text: string; previous: string | null } | null>(null)

  return <Dialog open onOpenChange={open => { if (!open && !save.isPending) close() }}>
    <DialogContent className="max-h-[88dvh] overflow-y-auto" onCloseAutoFocus={restoreFocus}>
      <DialogTitle>Cooking feedback</DialogTitle>
      <DialogDescription>Notes for your last 20 cooks of {recipe.name}. The recipe stays unchanged.</DialogDescription>
      {events.isPending && <p role="status">Loading meals…</p>}
      {events.isError && <Button onClick={() => void events.refetch()}>Retry loading meals</Button>}
      {events.data?.length === 0 && <p>Mark the recipe made to add your first observation.</p>}
      {events.data?.map(event => <section key={event.id} className="grid gap-2 rounded-lg border p-3">
        <h3 className="font-semibold">{new Date(event.date_made).toLocaleString()}</h3>
        {draft?.id === event.id ? <>
          <Textarea aria-label="Cooking observation" maxLength={2000} value={draft.text}
            disabled={save.isPending} placeholder="Seasoning, substitutions, actual prep time or what to try next time"
            onChange={e => setDraft({ ...draft, text: e.target.value })} />
          {save.error && <p role="alert">{save.error.message}</p>}
          <div className="flex gap-2">
            <Button disabled={save.isPending || (!draft.previous && !draft.text.trim())}
              onClick={() => save.mutate(draft, { onSuccess: () => setDraft(null) })}>
              {draft.text.trim() ? "Save feedback" : "Remove feedback"}
            </Button>
            <Button variant="ghost" disabled={save.isPending} onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </> : <>
          {event.feedback && <p className="whitespace-pre-wrap break-words">{event.feedback}</p>}
          <Button variant="outline" disabled={!!draft} onClick={() => {
            save.reset()
            setDraft({ id: event.id, previous: event.feedback, text: event.feedback ?? "" })
          }}>{event.feedback ? "Edit feedback" : "Add feedback"}</Button>
        </>}
      </section>)}
    </DialogContent>
  </Dialog>
}
