'use client'
import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { draftFor, parseDraft, importText, type Draft } from './draft'
import type { Recipe } from './model'
import { persist } from './persist'
import { recipePayload } from './payload'
import type { Box } from './book'
import { formatMeasure } from '../../domain/quantities/quantity'

export function Editor({
  box,
  owner,
  recipe,
  qualification,
  close,
}: {
  box?: Box
  owner?: string
  qualification?: { id: string; version: string }
  recipe?: Recipe
  close: () => void
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [original] = useState(recipe)
  const [snapshot] = useState(box?.raw)
  const [draft, set] = useState(() => {
    const initial = draftFor(original)
    if (!original && qualification) initial.name = 'RG2 TEST ' + qualification.id.slice(0, 8) + ' '
    return initial
  })
  const [text, paste] = useState('')
  const [mode, view] = useState<'edit' | 'paste' | 'review'>('edit')
  const [preview, show] = useState<Recipe>()
  const [error, warn] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const dirty = !!text || JSON.stringify(draft) !== JSON.stringify(draftFor(original))
  const changed = box?.raw !== snapshot
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  useEffect(() => {
    if (!dirty) return
    function protect(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty])
  function go(next: typeof mode) {
    warn('')
    view(next)
    dialog.current?.scrollTo(0, 0)
  }
  function cancel() {
    if (saving) return
    if (!dirty || window.confirm('Discard your unsaved recipe changes?')) close()
  }
  async function submit() {
    if (saving) return
    try {
      if (mode === 'paste') {
        set(importText(text, draft))
        go('edit')
        return
      }
      if (mode === 'edit') {
        const parsed = parseDraft(draft, original)
        if (owner) recipePayload(draft, original, parsed)
        if (qualification) parsed.id = qualification.id
        show(parsed)
        go('review')
        return
      }
      if (!preview || changed) return
      if (owner) {
        setSaving(true)
        const failure = await persist(
          owner,
          preview.id,
          original
            ? { kind: 'edit', revision: original.revision, draft }
            : { kind: 'create', draft },
          qualification?.version
        )
        if (failure) {
          warn(failure)
          return
        }
        close()
        if (!original) router.push('/recipes/' + preview.id)
        router.refresh()
        return
      }
      if (box?.save(preview, original ? 'Recipe updated' : 'Recipe saved')) {
        close()
        if (!original) router.push('/recipes/' + preview.id)
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Check your recipe.')
    } finally {
      setSaving(false)
    }
  }
  function field(key: keyof Draft, label: string, placeholder = '', rows = 0) {
    const props = {
      value: draft[key],
      placeholder,
      onChange: (e: { target: { value: string } }) => set({ ...draft, [key]: e.target.value }),
    }
    return (
      <label>
        {label}
        {rows ? (
          <textarea {...props} rows={rows} />
        ) : (
          <input
            {...props}
            maxLength={key === 'category' ? 80 : 500}
            type={['count', 'minutes'].includes(key) ? 'number' : 'text'}
          />
        )}
      </label>
    )
  }
  return (
    <dialog
      className="recipe-editor"
      aria-labelledby="editing"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="edit-top">
          <h2 id="editing">
            {mode === 'review'
              ? 'Review recipe'
              : mode === 'paste'
              ? 'Paste a recipe'
              : original
              ? 'Edit recipe'
              : 'New recipe'}
          </h2>
          <button aria-label="Close editor" type="button" onClick={cancel}>
            ×
          </button>
        </div>
        {mode === 'paste' ? (
          <>
            <p>
              Copy the title, ingredients and instructions from a website or note. Include the
              section headings. Plain text and Markdown both work.
            </p>
            <label>
              Recipe text
              <textarea
                rows={13}
                value={text}
                onChange={(e) => paste(e.target.value)}
                placeholder={
                  'Tomato toast\nServes 2\n\nIngredients\n2 slices bread\n1 tomato\n\nInstructions\nToast the bread.\nTop with sliced tomato.'
                }
              />
            </label>
          </>
        ) : mode === 'review' && preview ? (
          <>
            <h3>{preview.name}</h3>
            <p>
              {preview.category} · {preview.yield} {preview.kind}
              {preview.minutes ? ' · ' + preview.minutes + ' min' : ''}
            </p>
            <p>{preview.description}</p>
            {original && (
              <p className="edit-info">
                This updates the same recipe in your plan and Journal. Check your shopping list for
                changes to quantities and ingredients.
              </p>
            )}
            {preview.ingredients.map((g, i) => (
              <section key={i}>
                <h4>{g.label || 'Ingredients'}</h4>
                {g.items.map((item, j) => (
                  <div className="edit-line" key={j}>
                    <b>{formatMeasure(item.measure, 1, 1) || '—'}</b>
                    <span>
                      {item.name}
                      {item.alternatives && ' or ' + item.alternatives.join(' or ')}
                    </span>
                  </div>
                ))}
              </section>
            ))}
            {preview.method.map((g, i) => (
              <section key={i}>
                <h4>{g.label || 'Method'}</h4>
                <ol>
                  {g.steps.map((s, j) => (
                    <li key={j}>{s}</li>
                  ))}
                </ol>
              </section>
            ))}
            {preview.notes.map((n, i) => (
              <p key={i}>{n}</p>
            ))}
          </>
        ) : (
          <>
            <button className="edit-info" type="button" onClick={() => go('paste')}>
              {original ? 'Replace from pasted recipe' : 'Paste a recipe instead'} →
            </button>
            {field('name', 'Recipe name', 'What are we cooking?')}
            <div className="edit-grid">
              {field('category', 'Category')}
              {field('minutes', 'Minutes', 'Optional')}
              {field('count', 'Yield')}
              <label>
                Unit
                <select
                  value={draft.kind}
                  onChange={(e) => set({ ...draft, kind: e.target.value as Draft['kind'] })}
                >
                  <option value="servings">Servings</option>
                  {(!owner || draft.kind === 'pieces') && <option value="pieces">Pieces</option>}
                </select>
              </label>
            </div>
            {field(
              'ingredients',
              'Ingredients',
              '2 cups flour\n½ tsp salt\n## Filling\n3 apples',
              5
            )}
            <p>One item per line. Start section names with ##. Use “or” for alternatives.</p>
            {field('method', 'Instructions', 'One step per line', 5)}
            {field('notes', 'Kitchen notes', 'What would you do differently next time?', 2)}
            {field('tags', 'Tags', 'Quick, Vegetarian')}
            {(!owner || draft.description) && field('description', 'Description', 'Optional', 2)}
            {(!owner || draft.source) && field('source', 'Source link', 'https://…')}
          </>
        )}
        <div className="edit-bottom">
          {(error || changed || box?.error) && (
            <p role="alert">
              {changed
                ? 'Recipe box changed in another tab. Reopen before saving.'
                : error || box?.error}
            </p>
          )}
          <div>
            <button
              disabled={saving}
              type="button"
              onClick={() => (mode === 'edit' ? cancel() : go('edit'))}
            >
              {mode === 'edit' ? 'Cancel' : 'Back'}
            </button>
            <button className="recipe-primary" type="submit" disabled={changed || saving}>
              {saving
                ? 'Saving…'
                : mode === 'paste'
                ? 'Use this recipe'
                : mode === 'edit'
                ? 'Review recipe'
                : original
                ? 'Save changes'
                : 'Save recipe'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  )
}
