'use client'
import { useState } from 'react'
import { useBook, type Box } from './book'
import { filterRecipes } from './collection'
import { Editor } from './editor'
import { Notice } from './notice'
import Link from 'next/link'
import { Icon } from '../../icon'
import { yieldLabel, type Summary } from './model'
import { Controls, Entry, Restore } from './navigation'
import { listUrl, type Filters } from './route-state'

import { Photo } from '../../photo'
import { Feedback } from './feedback'
import { Journal } from '../journal/journal'
export function Meta({ r }: { r: Summary }) {
  return (
    <div className="meta">
      {r.minutes !== null && (
        <>
          <Icon name="clock" size={16} />
          {r.minutes} min
        </>
      )}
      <Icon name="people" size={16} />
      {yieldLabel(r)}
    </div>
  )
}
export function SampleList({ f }: { f: Filters }) {
  const box = useBook()
  const [archive, toggle] = useState(false)
  const [editing, edit] = useState(false)
  if (!box.book) return <p role="alert">{box.error}</p>
  const shown = box.ranked.filter((r) => box.book.archived.includes(r.id) === archive)
  return (
    <>
      <RecipeList
        owner="sample"
        f={f}
        {...filterRecipes(shown, f)}
        box={box}
        create={() => edit(true)}
        archive={archive}
      />
      {(archive || box.book.archived.length > 0) && (
        <button className="archive-link" onClick={() => toggle(!archive)}>
          {archive ? 'Return to recipe box' : 'Archived recipes · ' + box.book.archived.length}
        </button>
      )}
      {editing && <Editor box={box} close={() => edit(false)} />}
      <Notice box={box} />
    </>
  )
}
export function RecipeList({
  skipped = 0,
  writable,
  qualification,
  box,
  create,
  archive,
  owner,
  items,
  categories,
  tags,
  f,
}: {
  skipped?: number
  writable?: boolean
  qualification?: { id: string; version: string }
  box?: Box
  create?: () => void
  archive?: boolean
  owner: string
  items: Summary[]
  categories: string[]
  tags: string[]
  f: Filters
}) {
  const [adding, setAdding] = useState(false)
  const url = listUrl(f)
  const filtered = !!(f.q || f.category || f.tags.length || f.favorite)
  const pick = items.find((r) => r.photo === 3)
  const clear = listUrl({ ...f, q: '', category: '', tags: [], favorite: false })
  return (
    <>
      <Restore url={url} />
      {skipped > 0 && (
        <p role="status">
          {skipped} {skipped === 1 ? 'recipe needs' : 'recipes need'} review and cannot be
          displayed. Your saved data is unchanged.
        </p>
      )}
      {!archive && !filtered && pick && f.view === 'grid' && (
        <Entry url={url} id={pick.id} featured>
          <div>
            <small>
              <Icon name="spark" />
              Tonight’s pick
            </small>
            <h2>{pick.name}</h2>
            <Meta r={pick} />
            <strong>
              View recipe <Icon name="arrow" />
            </strong>
          </div>
          <Photo index={pick.photo} />
        </Entry>
      )}
      <div className="heading">
        <h1>{archive ? 'Archived recipes' : 'Recipe box'}</h1>
        <span aria-live="polite">
          {items.length} {items.length === 1 ? 'recipe' : 'recipes'}
        </span>
        <Journal owner={owner} key={owner} />
        <Feedback />
        {(create || writable || qualification) && !archive && (
          <button className="recipe-primary" onClick={create ?? (() => setAdding(true))}>
            ＋ {qualification ? 'Add test recipe' : 'Add recipe'}
          </button>
        )}
      </div>
      {(writable || qualification) && adding && <Editor qualification={qualification} owner={owner} close={() => setAdding(false)} />}
      <Controls key={f.q} f={f} categories={categories} />
      <nav className="chips" aria-label="Filters">
        <Link
          scroll={false}
          aria-current={f.favorite}
          href={listUrl({ ...f, favorite: !f.favorite })}
        >
          <Icon name="heart" size={16} filled={f.favorite} />
          Favorites
        </Link>
        {[...new Set([...tags, ...f.tags])].map((t) => {
          const on = f.tags.includes(t)
          return (
            <Link
              scroll={false}
              key={t}
              aria-current={on}
              href={listUrl({ ...f, tags: on ? f.tags.filter((v) => v !== t) : [...f.tags, t] })}
            >
              {t}
              {on ? ' ×' : ''}
            </Link>
          )
        })}
        {filtered && (
          <Link className="clear" href={clear}>
            Clear filters
          </Link>
        )}
      </nav>
      <div className={'collection ' + f.view}>
        {items.map((r) => (
          <div
            className={!box && r.photo === null ? 'recipe-tile no-image' : 'recipe-tile'}
            key={r.id}
          >
            <Entry url={url} id={r.id}>
              {(box || r.photo !== null) && <Photo index={r.photo} />}
              <div className="info">
                <small>
                  {r.category}
                  {!box && r.favorite && (
                    <span role="img" aria-label="Favorite">
                      <Icon name="heart" size={17} filled />
                    </span>
                  )}
                </small>
                <h2>{r.name}</h2>
                <Meta r={r} />
                {!box && r.timesMade > 0 && (
                  <p className="history-note">
                    Cooked {r.timesMade === 1 ? 'once' : r.timesMade + ' times'}
                  </p>
                )}
              </div>
            </Entry>
            {box && (
              <button
                className="tile-heart"
                aria-label={'Favorite ' + r.name}
                aria-pressed={r.favorite}
                onClick={() => box.favorite(box.all.find((i) => i.id === r.id)!)}
              >
                <Icon name="heart" size={18} filled={r.favorite} />
              </button>
            )}
          </div>
        ))}
      </div>
      {!items.length && (
        <div className="empty">
          <Icon name="book" size={48} />
          <h2>
            {filtered
              ? 'No matching recipes'
              : skipped
              ? 'No readable recipes'
              : 'Your recipe box is empty'}
          </h2>
          {filtered && <Link href={clear}>Clear filters</Link>}
        </div>
      )}
    </>
  )
}
