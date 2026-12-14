import { accountReads } from './account-reads'
import { record } from './row'
import { uuid } from './collection'
import { plannerStore } from '../planner/store'
const api = 'http://127.0.0.1:54321'
export function hostedMode() {
  return process.env.RG_V2_SOURCE === 'hosted-readonly' || process.env.RG_V2_SOURCE === 'hosted-qualification'
}
export function accountMode() {
  return hostedMode() || localMode()
}
export function localMode() {
  if (process.env.VERCEL_ENV) throw Error('Local mode unavailable on Vercel')
  const mode = process.env.RG_V2_SOURCE
  if (mode === 'local' || mode === 'local-readonly') return true
  if (mode !== undefined || process.env.RG_V2_LOCAL_KEY !== undefined)
    throw Error('Invalid cookbook configuration')
  return false
}
function apiKey() {
  const key = process.env.RG_V2_LOCAL_KEY
  if (!localMode() || !key) throw Error('Local API key required')
  if (key.startsWith('sb_publishable_')) return key
  try {
    const payload = record(JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()))
    if (payload.role === 'anon') return key
  } catch {}
  throw Error('Expected local public key')
}
export async function passwordLogin(email: string, password: string) {
  const response = await fetch(api + '/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: { apikey: apiKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) return null
  const { access_token: token, expires_in: seconds } = record(await response.json())
  if (typeof token !== 'string' || !token) return null
  if (
    process.env.RG_V2_SOURCE === 'local-readonly' &&
    (typeof seconds !== 'number' || !Number.isSafeInteger(seconds) || seconds <= 0)
  )
    return null
  return { token, seconds: typeof seconds === 'number' ? seconds : 3600 }
}
export async function ownerReads(token: string | undefined) {
  if (!token) return null
  const key = apiKey()
  function get(path: string) {
    if (
      !/^\/(?:auth\/v1\/user$|rest\/v1\/(?:recipes|recipe_history|weekly_plans|plan_templates|pantry_items|shopping_list|user_config)\?)/.test(
        path
      )
    )
      throw Error('Unexpected kitchen read')
    return fetch(api + path, {
      method: 'GET',
      headers: { apikey: key, Authorization: 'Bearer ' + token },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
  }
  const response = await get('/auth/v1/user')
  if (response.status === 401 || response.status === 403) return null
  if (!response.ok) throw Error('Identity unavailable')
  const identity = record(await response.json())
  const owner = identity.id
  if (typeof owner !== 'string' || !uuid.test(owner)) throw Error('Invalid identity')
  const writable =
    process.env.RG_V2_SOURCE === 'local' &&
    process.env.RG_V2_WRITE_OWNERS?.split(',').includes(owner) === true &&
    (identity.email === 'willow-a@example.test' || identity.email === 'willow-b@example.test')
  return {
    ...accountReads(owner, get),
    writable,
    async shopping(body: object) {
      if (!writable) throw Error('Read-only kitchen')
      return fetch(api + '/v2/shopping', {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...body, owner }),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(45000),
      })
    },
    planner: plannerStore(
      owner,
      get,
      !writable
        ? undefined
        : async (path, method, body) =>
            fetch(api + '/rest/v1/' + path, {
              method,
              headers: {
                apikey: key,
                Authorization: 'Bearer ' + token,
                'Content-Type': 'application/json',
                Prefer: 'return=representation',
              },
              body: JSON.stringify(body),
              redirect: 'error',
              cache: 'no-store',
              signal: AbortSignal.timeout(10000),
            })
    ),
  }
}
