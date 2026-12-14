export type Params = Record<string, string | string[] | undefined>
const sorts = ['lastMade', 'name', 'newest', 'timesMade'] as const
function first(v: Params[string]) {
  return (Array.isArray(v) ? v[0] : v)?.trim() || ''
}
export function parseFilters(p: Params) {
  const tags = Array.isArray(p.tags) ? p.tags : [first(p.tags)]
  return {
    q: first(p.q).slice(0, 200),
    category: first(p.category).slice(0, 80),
    tags: [...new Set(tags.map((x) => x.trim().slice(0, 80)).filter(Boolean))].slice(0, 20),
    favorite: first(p.favorite) === 'true',
    sort: sorts.find((v) => v === first(p.sort)) || 'lastMade',
    view: first(p.view) === 'list' ? 'list' : 'grid',
  }
}
export type Filters = ReturnType<typeof parseFilters>
export function listUrl(f: Filters) {
  const p = new URLSearchParams()
  if (f.q) p.set('q', f.q)
  if (f.category) p.set('category', f.category)
  for (const t of f.tags) p.append('tags', t)
  if (f.favorite) p.set('favorite', 'true')
  if (f.sort !== 'lastMade') p.set('sort', f.sort)
  if (f.view === 'list') p.set('view', 'list')
  return '/recipes' + (p.size ? '?' + p : '')
}
