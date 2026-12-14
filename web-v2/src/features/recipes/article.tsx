'use client'
import { persist } from './persist'
import { useRouter } from 'next/navigation'
import { dateKey } from '../../lib/planner-utils'
import { useTransition, useState } from 'react'
import { useBook, type Box } from './book'
import { Editor } from './editor'
import { Notice } from './notice'
import { exportText } from './draft'
import type { Recipe } from './model'
import Link from 'next/link'
import { AddDinner } from '@/features/planner/add'

import { parseFilters, listUrl, type Params } from '@/features/recipes/route-state'
import { Photo } from '@/photo'
import { Meta } from '@/features/recipes/recipe-list'
import { Checklist } from '@/features/recipes/ingredient-checklist'
import { Back } from '@/features/recipes/navigation'

export function SampleRecipe({
  id,
  initial,
  query,
}: {
  id: string
  initial: Recipe | null
  query: Params
}) {
  const box = useBook()
  if (!box.book) return <p role="alert">{box.error}</p>
  const r = box.book.saved.find((s) => s.id === id) ?? initial
  if (!r && !box.ready) return <p role="status">Opening saved recipe…</p>
  if (!r)
    return (
      <div className="empty">
        <h1>Recipe unavailable</h1>
        <Link href="/recipes">Back to recipes</Link>
      </div>
    )
  return <Article r={r} query={query} box={box} />
}
function Actions({ box, r }: { box: Box; r: Recipe }) {
  const [editing, edit] = useState(false)
  const [copy, status] = useState('')
  const archived = box.book.archived.includes(r.id)
  const stats = box.ranked.find((s) => s.id === r.id)
  return (
    <>
      <div className="recipe-actions">
        <button aria-pressed={r.favorite} onClick={() => box.favorite(r)}>
          {r.favorite ? '♥ Favorited' : '♡ Favorite'}
        </button>
        <button onClick={() => box.made(r)}>Mark made</button>
        <button onClick={() => edit(true)}>Edit recipe</button>
        <details>
          <summary>More</summary>
          <div>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(exportText(r))
                  status('Recipe copied')
                } catch {
                  status('Clipboard unavailable. Use Print to save a copy.')
                }
              }}
            >
              Copy recipe
            </button>
            <button onClick={() => window.print()}>Print recipe</button>
            <button onClick={() => box.archive(r.id)}>
              {archived ? 'Restore recipe' : 'Archive recipe'}
            </button>
          </div>
        </details>
      </div>
      {copy && <p role="status">{copy}</p>}
      {archived ? (
        <p>Archived. Existing plans and shopping lists still include this recipe.</p>
      ) : (
        !!stats?.timesMade && (
          <p className="recipe-stats">
            Made {stats.timesMade} {stats.timesMade === 1 ? 'time' : 'times'}
          </p>
        )
      )}
      {editing && <Editor box={box} recipe={r} close={() => edit(false)} />}
      <Notice box={box} />
    </>
  )
}
type Qualification = { id: string; version: string }
function AccountActions({ owner, r, qualification }: { owner: string; r: Recipe; qualification?: Qualification }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [editing, edit] = useState(false)
  const [message, setMessage] = useState('')
  function run(made: boolean) {
    setMessage('')
    start(async () => {
      try {
        const failure = await persist(
          owner,
          r.id,
          made
            ? { kind: 'made', day: dateKey(new Date()) }
            : { kind: 'favorite', favorite: !r.favorite, revision: r.revision },
          qualification?.version
        )
        setMessage(
          failure ||
            (made
              ? 'Added to Kitchen Journal'
              : r.favorite
              ? 'Removed from favorites'
              : 'Added to favorites')
        )
        if (!failure) router.refresh()
      } catch {
        setMessage('Could not confirm the save. Reload to check.')
      }
    })
  }
  return (
    <>
      <div className="recipe-actions">
        <button disabled={pending} aria-pressed={r.favorite} onClick={() => run(false)}>
          {r.favorite ? '♥ Favorited' : '♡ Favorite'}
        </button>
        {!qualification && <button disabled={pending} onClick={() => run(true)}>
          Mark made
        </button>}
        <button
          disabled={pending}
          onClick={() => {
            setMessage('')
            edit(true)
          }}
        >
          Edit recipe
        </button>
        <Link href={'/recipes/planner?recipe=' + r.id}>Plan this meal →</Link>
      </div>
      <p role="status">{pending ? 'Saving…' : message}</p>
      {editing && <Editor qualification={qualification} owner={owner} recipe={r} close={() => edit(false)} />}
    </>
  )
}
export function Article({
  r,
  query,
  box,
  account,
  qualification,
}: {
  qualification?: Qualification
  account?: string
  r: Recipe
  query: Params
  box?: Box
}) {
  const fromPlan =
    !!box &&
    query.from === 'planner' &&
    typeof query.week === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(query.week)
  return (
    <article>
      <title>{r.name} · Recipe Genie</title>
      {box && query.from === 'today' ? (
        <Link href="/today" className="back">
          ← Back to Today
        </Link>
      ) : fromPlan ? (
        <Link className="back" href={'/planner?week=' + query.week}>
          ← Back to plan
        </Link>
      ) : (
        <Back url={listUrl(parseFilters(query))} />
      )}
      <div className={!box && r.photo === null ? 'hero text-hero' : 'hero'}>
        <div>
          <small>
            {[r.category, ...r.tags].join(' · ')}
          </small>
          <h1>{r.name}</h1>
          {r.description && <p>{r.description}</p>}
          <Meta r={r} />
          {r.source && (
            <a className="recipe-source" href={r.source} target="_blank" rel="noreferrer">
              Original recipe ↗
            </a>
          )}
          {!!box && !fromPlan && <AddDinner recipe={r.id} name={r.name} />}
        </div>
        {(box || r.photo !== null) && <Photo index={r.photo} />}
      </div>
      {account && <AccountActions qualification={qualification} owner={account} r={r} />}
      {box && <Actions box={box} r={r} />}
      <div className="prep">
        <Checklist
          recipe={!!box ? r.id : undefined}
          key={r.id + r.revision}
          groups={r.ingredients}
          base={r.yield}
          kind={r.kind}
        />
        <div>
          <Method key={r.id + r.revision} groups={r.method} />
          {!!r.notes.length && (
            <div className="notes">
              <h3>Kitchen notes</h3>
              {r.notes.map((n, i) => (
                <p key={i}>{n}</p>
              ))}
            </div>
          )}
        </div>
      </div>
    </article>
  )
}

function Method({ groups }: { groups: Recipe['method'] }) {
  const [current, select] = useState<number | null>(null)
  let offset = 0
  return (
    <>
      <h2>Method</h2>
      <p className="method-hint">
        {groups.some((group) => group.steps.length)
          ? 'Tap a step to keep your place.'
          : 'No instructions saved for this recipe.'}
      </p>
      {groups.map((group, i) => (
        <section key={i}>
          {group.label && <h3>{group.label}</h3>}
          <ol>
            {group.steps.map((text) => {
              const step = ++offset
              return (
                <li key={step}>
                  <button
                    className="method-step"
                    aria-pressed={step === current}
                    onClick={() => select(step === current ? null : step)}
                  >
                    <span>{step}</span>
                    {text}
                  </button>
                </li>
              )
            })}
          </ol>
        </section>
      ))}
    </>
  )
}
