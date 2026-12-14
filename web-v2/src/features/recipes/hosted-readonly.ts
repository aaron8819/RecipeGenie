import 'server-only'
import { accountReads } from './account-reads'
import { plannerStore } from '../planner/store'
import { uuid } from './collection'
import { record } from './row'

// No runtime configuration or route enables this adapter. Supply a test transport explicitly.
export type Target = Readonly<{
  projectRef: string
  origin: string
  owner: string
  publishableKey: string
}>
const tables = new Set([
  'recipes',
  'recipe_history',
  'weekly_plans',
  'plan_templates',
  'pantry_items',
  'shopping_list',
  'user_config',
])

export function validateRead(path: string, owner: string) {
  const split = path.indexOf('?')
  const table = path.slice('/rest/v1/'.length, split)
  const params = new URLSearchParams(path.slice(split + 1))
  if (
    split < 0 ||
    !path.startsWith('/rest/v1/') ||
    !tables.has(table) ||
    path.includes('#') ||
    params.getAll('user_id').length !== 1 ||
    params.get('user_id') !== 'eq.' + owner ||
    params.getAll('select').length !== 1 ||
    !params.get('select')?.split(',').includes('user_id')
  )
    throw Error('Invalid kitchen read')
}

// Unverified claims can only reject a request. Auth must confirm the identity.
function expiry(token: string, origin: string, owner: string) {
  try {
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return 0
    const p = record(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()))
    if (
      p.iss !== origin + '/auth/v1' ||
      p.role !== 'authenticated' ||
      p.sub !== owner ||
      p.aud !== 'authenticated' ||
      p.is_anonymous === true ||
      typeof p.exp !== 'number' ||
      !Number.isSafeInteger(p.exp)
    )
      return 0
    return p.exp * 1000
  } catch {
    return 0
  }
}
function validateTarget(target: Target) {
  const { projectRef, origin, owner, publishableKey } = target
  if (
    typeof projectRef !== 'string' ||
    !/^[a-z]{20}$/.test(projectRef) ||
    origin !== 'https://' + projectRef + '.supabase.co' ||
    typeof owner !== 'string' ||
    !uuid.test(owner) ||
    typeof publishableKey !== 'string' ||
    !/^sb_publishable_[A-Za-z0-9_-]{15,}$/.test(publishableKey)
  )
    throw Error('Invalid read-only target')
}

export class SessionRejected extends Error {}

export async function verifiedLogin(
  target: Target,
  email: string,
  password: string,
  send: typeof fetch
) {
  validateTarget(target)
  const response = await send(target.origin + '/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: { apikey: target.publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (response.redirected) throw Error('Unexpected redirect')
  if ([400, 401, 403].includes(response.status)) return null
  if (!response.ok) throw Error('Sign-in unavailable')
  const { access_token: token, expires_in: lifetime } = record(await response.json())
  if (
    typeof token !== 'string' ||
    typeof lifetime !== 'number' ||
    !Number.isSafeInteger(lifetime) ||
    lifetime <= 0
  )
    return null
  try {
    await hostedReadOnly(target, token, send)
  } catch (error) {
    if (error instanceof SessionRejected) return null
    throw error
  }
  const seconds = Math.min(
    lifetime,
    Math.floor((expiry(token, target.origin, target.owner) - Date.now()) / 1000)
  )
  return seconds > 0 ? { token, seconds } : null
}

export async function hostedReadOnly(target: Target, token: string, send: typeof fetch) {
  validateTarget(target)
  const { origin, owner, publishableKey } = target
  const expires = expiry(token, origin, owner)
  async function request(path: string) {
    if (Date.now() >= expires) throw new SessionRejected('Invalid or expired session')
    try {
      const response = await send(origin + path, {
        method: 'GET',
        headers: { apikey: publishableKey, Authorization: 'Bearer ' + token },
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(8000),
      })
      if (response.status === 401 || Date.now() >= expires)
        throw new SessionRejected('Session expired')
      if (!response.ok || response.redirected) throw Error()
      return response
    } catch (error) {
      if (error instanceof SessionRejected) throw error
      throw Error('Read-only kitchen unavailable')
    }
  }
  const identity = record(await (await request('/auth/v1/user')).json())
  if (identity.id !== owner || identity.is_anonymous === true)
    throw new SessionRejected('Unexpected kitchen identity')
  function get(path: string) {
    validateRead(path, owner)
    return request(path)
  }
  const { week, templates } = plannerStore(owner, get)
  return {
    ...accountReads(owner, get),
    writable: false as const,
    planner: { week, templates },
  }
}
