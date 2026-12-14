'use server'
import { cookies } from 'next/headers'
import { cookbook, recipeQualification } from './session'
import { uuid } from './collection'
import { recipePayload } from './payload'
import { parseDraft, type Draft } from './draft'
import { dayOf, toLocalNoonISOString } from '../../lib/planner-utils'
type Change =
  | { kind: 'create'; draft: Draft }
  | { kind: 'edit'; revision: string; draft: Draft }
  | { kind: 'favorite'; favorite: boolean; revision: string }
  | { kind: 'made'; day: string }
const conflict = 'This recipe changed. Reopen it to see the latest version.'
export async function persist(owner: string, id: string, change: Change, version?: string) {
  try {
    const source = await cookbook()
    const test = await recipeQualification(id, version)
    const marker = 'RG2 TEST ' + id.slice(0, 8)
    if (test && change.kind === 'made') return 'History is read only.'
    if (
      !source ||
      !('writable' in source) ||
      (!source.writable && !test) ||
      source.owner !== owner ||
      !uuid.test(id)
    )
      return 'Reopen your kitchen and sign in again.'
    const current = change.kind === 'create' ? undefined : await source.getRecipe(id)
    if (change.kind !== 'create' && !current) return conflict
    if (test && current && !current.name.startsWith(marker)) return conflict
    if (test && (change.kind === 'edit' || change.kind === 'create') &&
        !change.draft.name.trim().startsWith(marker))
      return 'Keep the test prefix ' + marker
    const query = new URLSearchParams({ select: 'recipe_uuid,user_id' })
    const identity = { user_id: source.owner, recipe_uuid: id }
    let table = 'recipes',
      method = 'POST',
      body: object
    if (change.kind === 'made') {
      const date = dayOf(change.day)
      if (Math.abs(+date - Date.now()) > 36 * 3600000) return 'Check the date on your device.'
      table = 'recipe_history'
      body = { ...identity, date_made: toLocalNoonISOString(date) }
    } else {
      if (change.kind !== 'create') {
        if (!current || current.revision !== change.revision) return conflict
        method = 'PATCH'
        query.set('user_id', 'eq.' + owner)
        query.set('recipe_uuid', 'eq.' + id)
        query.set('updated_at', 'eq.' + current.revision)
      }
      if (change.kind === 'favorite' && typeof change.favorite === 'boolean')
        body = { favorite: change.favorite }
      else if (change.kind === 'create' || change.kind === 'edit') {
        const fields = recipePayload(
          change.draft,
          current ?? undefined,
          parseDraft(change.draft, current ?? undefined)
        )
        body = change.kind === 'create' ? { ...fields, ...identity, id } : fields
      } else return 'Unsupported action.'
    }
    const token = test?.token ?? (await cookies()).get('rg-v2-local')?.value
    if (!token) return 'Sign in again.'
    const origin = test?.origin ?? 'http://127.0.0.1:54321'
    const response = await fetch(origin + '/rest/v1/' + table + '?' + query, {
      method,
      headers: {
        apikey: test?.publishableKey ?? process.env.RG_V2_LOCAL_KEY!,
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    if (!response.ok)
      return response.status === 409
        ? conflict
        : 'Could not save. Check your entries and try again.'
    const rows = await response.json()
    if (
      !Array.isArray(rows) ||
      rows.length !== 1 ||
      rows[0].recipe_uuid !== id ||
      rows[0].user_id !== owner
    )
      return conflict
    return ''
  } catch {
    return 'Save could not be confirmed. Reload before trying again.'
  }
}
