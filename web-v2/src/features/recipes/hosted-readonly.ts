import 'server-only'
import { accountReads } from './account-reads'
import { plannerStore } from '../planner/store'
import { uuid } from './collection'
import { record } from './row'

export type Target = Readonly<{
  projectRef: string
  origin: string
  owner: string
  publishableKey: string
  ownerEmail?: string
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
      // GoTrue skips session lookup and may log out every device without a session ID.
      typeof p.session_id !== 'string' ||
      !uuid.test(p.session_id) ||
      p.session_id === '00000000-0000-0000-0000-000000000000' ||
      typeof p.exp !== 'number' ||
      !Number.isSafeInteger(p.exp)
    )
      return 0
    return p.exp * 1000
  } catch {
    return 0
  }
}
export function validateTarget(target: Target) {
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

export type LoginResult = { token: string; seconds: number; factor?: string }

async function authPost(
  target: Target,
  path: string,
  body: object,
  send: typeof fetch,
  token?: string,
) {
  validateTarget(target)
  const response = await send(target.origin + '/auth/v1/' + path, {
    method: 'POST',
    headers: {
      apikey: target.publishableKey,
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: JSON.stringify(body),
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (response.redirected) throw Error('Unexpected redirect')
  if ([400, 401, 403, 422].includes(response.status)) return null
  if (!response.ok) throw Error('Authentication unavailable')
  return response
}

export async function logout(target: Target, token: string, send: typeof fetch) {
  if (expiry(token, target.origin, target.owner) > Date.now())
    await authPost(target, 'logout?scope=local', {}, send, token)
}

export async function verifiedLogin(
  target: Target,
  email: string,
  password: string,
  send: typeof fetch,
) {
  if (target.ownerEmail && target.ownerEmail !== email.toLowerCase()) return null
  const response = await authPost(target, 'token?grant_type=password', { email, password }, send)
  return verifySession(target, response, send, false)
}

export async function verifyCode(
  target: Target,
  token: string,
  factor: string,
  code: string,
  send: typeof fetch,
) {
  if (
    !uuid.test(factor) ||
    !/^\d{6}$/.test(code) ||
    expiry(token, target.origin, target.owner) <= Date.now()
  )
    return null
  const path = 'factors/' + factor
  const challenge = await authPost(target, path + '/challenge', {}, send, token)
  if (!challenge) return null
  const { id } = record(await challenge.json())
  if (typeof id !== 'string' || !uuid.test(id)) throw Error('Invalid challenge')
  const response = await authPost(target, path + '/verify', { code, challenge_id: id }, send, token)
  return verifySession(target, response, send, true)
}

async function verifySession(
  target: Target,
  response: Response | null,
  send: typeof fetch,
  requireMfa: boolean,
): Promise<LoginResult | null> {
  if (!response) return null
  const { access_token: token, expires_in: lifetime } = record(await response.json())
  if (
    typeof token !== 'string' ||
    typeof lifetime !== 'number' ||
    !Number.isSafeInteger(lifetime) ||
    lifetime <= 0
  )
    return null
  let factor
  try {
    const identity = await verifyIdentity(target, token, send)
    if (requireMfa && !identity.elevated) return null
    factor = identity.factor
  } catch (error) {
    if (error instanceof SessionRejected) return null
    throw error
  }
  const seconds = Math.min(
    lifetime,
    Math.floor((expiry(token, target.origin, target.owner) - Date.now()) / 1000),
  )
  return seconds > 0 ? { token, seconds, ...(factor && { factor }) } : null
}

async function verifyIdentity(target: Target, token: string, send: typeof fetch) {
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
      if (response.status === 401 || response.status === 403 || Date.now() >= expires)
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
  if (
    target.ownerEmail &&
    (!identity.email_confirmed_at ||
      typeof identity.email !== 'string' ||
      identity.email.toLowerCase() !== target.ownerEmail)
  )
    throw new SessionRejected('Unverified account')
  // Auth has accepted this exact token. A verified factor always requires AAL2.
  const claims = record(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()))
  const elevated = claims.aal === 'aal2'
  const factors = identity.factors ?? []
  if (!Array.isArray(factors)) throw new SessionRejected('Invalid factors')
  const verified = factors.map(record).filter((f) => f.status === 'verified')
  if (!elevated && verified.length) {
    const factor = verified.find((f) => f.factor_type === 'totp')?.id
    if (typeof factor !== 'string' || !uuid.test(factor))
      throw new SessionRejected('Unsupported second factor')
    return { request, elevated, factor }
  }
  return { request, elevated }
}

export async function hostedReadOnly(target: Target, token: string, send: typeof fetch) {
  const { owner } = target
  const { request, factor } = await verifyIdentity(target, token, send)
  if (factor) throw new SessionRejected('Second factor required')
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
