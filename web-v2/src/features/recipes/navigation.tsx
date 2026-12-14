'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, type ReactNode } from 'react'
import { listUrl, type Filters } from './route-state'
import { Icon } from '../../icon'
let origin: { url: string; id: string; top: number } | undefined
export function Restore({ url }: { url: string }) {
  useEffect(() => {
    const saved = origin
    origin = undefined
    if (saved?.url === url) {
      document.getElementById(saved.id)?.focus({ preventScroll: true })
      window.scrollTo(0, saved.top)
    }
  }, [url])
  return null
}
export function Entry({
  url,
  id,
  featured = false,
  children,
}: {
  url: string
  id: string
  featured?: boolean
  children: ReactNode
}) {
  const key = featured ? 'pick' : id
  return (
    <Link
      className={featured ? 'hero' : 'card'}
      id={key}
      prefetch={false}
      href={url.replace('/recipes', '/recipes/' + id)}
      onNavigate={() => {
        origin = { url, id: key, top: window.scrollY }
      }}
    >
      {children}
    </Link>
  )
}
export function Back({ url }: { url: string }) {
  const router = useRouter()
  return (
    <Link
      className="back"
      href={url}
      onNavigate={(e) => {
        if (origin?.url === url) {
          e.preventDefault()
          router.back()
        }
      }}
    >
      <Icon name="arrow" />
      Back to recipes
    </Link>
  )
}
export function Controls({ f, categories }: { f: Filters; categories: string[] }) {
  const router = useRouter()
  function change(p: Partial<Filters>) {
    router.push(listUrl({ ...f, ...p }), { scroll: false })
  }
  return (
    <form
      className="bar"
      onSubmit={(e) => {
        e.preventDefault()
        change({ q: String(new FormData(e.currentTarget).get('q')).trim() })
      }}
    >
      <label className="search">
        <Icon name="search" />
        <input
          aria-label="Search recipes"
          type="search"
          name="q"
          maxLength={200}
          defaultValue={f.q}
          placeholder="Recipe or ingredient"
        />
        <button aria-label="Search">
          <Icon name="arrow" />
        </button>
      </label>
      <select
        aria-label="Category"
        value={f.category}
        onChange={(e) => change({ category: e.target.value })}
      >
        <option value="">All categories</option>
        {categories.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      <select
        aria-label="Sort recipes"
        value={f.sort}
        onChange={(e) => change({ sort: e.target.value as Filters['sort'] })}
      >
        <option value="lastMade">Recently made</option>
        <option value="timesMade">Most cooked</option>
        <option value="name">Name A–Z</option>
        <option value="newest">Newest added</option>
      </select>
      <div className="modes">
        {(['grid', 'list'] as const).map((view) => (
          <button
            key={view}
            type="button"
            aria-label={view + ' view'}
            aria-pressed={view === f.view}
            onClick={() => change({ view })}
          >
            <Icon name={view} />
          </button>
        ))}
      </div>
    </form>
  )
}
