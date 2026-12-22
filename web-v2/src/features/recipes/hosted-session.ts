import 'server-only'
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { validateTarget, type LoginResult } from './hosted-readonly'

export const hostedCookie = '__Host-rg-v2'
export const hostedOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: '/',
} as const

export function hostedConfig(headers: Pick<Headers, 'get'>, action = false) {
  const env = process.env
  const host = env.VERCEL_URL
  const testRecipe = env.RG_V2_TEST_RECIPE_ID
  if (env.RG_V2_SOURCE === 'hosted-qualification') {
    if (!testRecipe || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(testRecipe))
      throw Error('Invalid test recipe')
  } else if (env.RG_V2_SOURCE !== 'hosted-readonly' || testRecipe !== undefined) {
    throw Error('Private preview unavailable')
  }
  const projectRef = env.RG_V2_PROJECT_REF
  const secret = env.RG_V2_COOKIE_KEY
  if (
    env.VERCEL_ENV !== 'preview' ||
    !host ||
    !/^[a-z0-9-]+\.vercel\.app$/.test(host) ||
    headers.get('host') !== host ||
    headers.get('x-forwarded-proto') !== 'https' ||
    (action && headers.get('origin') !== 'https://' + host) ||
    projectRef !== 'eyaoahwzixqetjgfghsh' ||
    !env.RG_V2_OWNER_EMAIL ||
    !secret ||
    !/^[a-f0-9]{64}$/i.test(secret) ||
    env.RG_V2_LOCAL_KEY !== undefined ||
    env.RG_V2_WRITE_OWNERS !== undefined
  )
    throw Error('Private preview unavailable')
  const target = {
    projectRef,
    owner: env.RG_V2_OWNER ?? '',
    ownerEmail: env.RG_V2_OWNER_EMAIL.toLowerCase(),
    origin: 'https://' + projectRef + '.supabase.co',
    publishableKey: env.RG_V2_PUBLISHABLE_KEY ?? '',
  }
  validateTarget(target)
  return {
    target,
    testRecipe,
    key: Buffer.from(secret, 'hex'),
    context: Buffer.from([host, projectRef, target.owner, env.RG_V2_SOURCE, testRecipe].join('|')),
  }
}

type Config = ReturnType<typeof hostedConfig>
type Session = { token: string; expires: number; version: string; factor?: string }

// Never persist refresh tokens. Each preview host has an independent session.
export function seal(config: Config, { token, seconds, factor }: LoginResult) {
  const lifetime = Math.min(seconds, factor ? 300 : 3600)
  const session: Session = {
    token,
    factor,
    expires: Date.now() + lifetime * 1000,
    version: randomUUID(),
  }
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', config.key, iv)
  cipher.setAAD(config.context)
  const body = cipher.update(JSON.stringify(session))
  const value = Buffer.concat([iv, body, cipher.final(), cipher.getAuthTag()]).toString('base64url')
  if (value.length > 3800) throw Error('Session too large')
  return { value, lifetime }
}

export function open(config: Config, value?: string): Session | null {
  if (!value || value.length > 3800) return null
  try {
    const data = Buffer.from(value, 'base64url')
    const cipher = createDecipheriv('aes-256-gcm', config.key, data.subarray(0, 12))
    cipher.setAAD(config.context)
    cipher.setAuthTag(data.subarray(-16))
    const plain = Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()])
    const session: Session = JSON.parse(plain.toString())
    return session.expires > Date.now() ? session : null
  } catch {
    return null
  }
}
