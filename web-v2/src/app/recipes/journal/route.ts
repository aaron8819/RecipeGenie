import { cookbook } from '@/features/recipes/session'
import { validIds } from '@/features/journal/reads'
function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}
export async function GET(request: Request) {
  try {
    const source = await cookbook()
    if (!source || request.headers.get('x-kitchen') !== source.owner) return reply(null, 401)
    const query = new URL(request.url).searchParams
    const journal = source.journal
    switch (query.get('read')) {
      case 'settings':
        return reply(await journal.weekStart())
      case 'titles': {
        const ids = query.getAll('id')
        if (validIds(ids)) return reply(await journal.titles(ids))
        break
      }
      case 'events': {
        const from = new Date(query.get('from') || '')
        const to = new Date(query.get('to') || '')
        const days = (to.getTime() - from.getTime()) / 86400000
        if (days >= 42 && days <= 50)
          return reply(await journal.events(from.toISOString(), to.toISOString()))
      }
    }
    return reply(null, 400)
  } catch {
    return reply(null, 503)
  }
}
