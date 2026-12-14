import { rehearsal } from './rehearsal'
import { AccountNav } from '@/app/kitchen-switch'
import 'server-only'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import {
  hostedReadOnly,
  logout,
  SessionRejected,
  verifiedLogin,
  verifyCode,
  type LoginResult,
} from './hosted-readonly'
import { hostedConfig, hostedCookie, hostedOptions, open, seal } from './hosted-session'
import { hostedMode, localMode, ownerReads, passwordLogin } from './local'
import { issue, lookup, revoke } from './pilot-session'
import { SessionWatch } from './session-watch'
const cookie = 'rg-v2-local'
function pilot() {
  return process.env.RG_V2_SOURCE === 'local-readonly'
}
const preview = cache(async () => {
  const config = hostedConfig(await headers())
  const session = open(config, (await cookies()).get(hostedCookie)?.value)
  if (!session || session.factor) return null
  try {
    const source = await hostedReadOnly(config.target, session.token, fetch)
    const qualification = config.testRecipe
      ? { id: config.testRecipe, version: session.version }
      : undefined
    return { session, source: { ...source, qualification } }
  } catch (error) {
    if (error instanceof SessionRejected) return null
    throw error
  }
})

export async function testRecipeAccess() {
  if (!hostedMode()) return
  return (await preview())?.source.qualification
}

export async function recipeQualification(id: string, version?: string) {
  if (!hostedMode()) return null
  const config = hostedConfig(await headers(), true)
  const active = await preview()
  if (!active || !config.testRecipe || config.testRecipe !== id || active.session.version !== version) return null
  return { token: active.session.token, ...config.target }
}

export async function pilotStatus() {
  if (hostedMode()) return (await preview())?.session.version ?? null
  if (!pilot()) return null
  await checkHost()
  const entry = lookup((await cookies()).get(cookie)?.value)
  return entry?.version ?? null
}
async function checkHost() {
  const host = (await headers()).get('host')
  if (!localMode() || host !== '127.0.0.1:3107')
    throw Error('Local cookbook requires loopback port 3107')
}
export async function cookbook() {
  if (hostedMode()) return (await preview())?.source ?? null
  if (!localMode()) return import('./read')
  await checkHost()
  const id = (await cookies()).get(cookie)?.value
  if (!pilot()) return ownerReads(id)
  const session = lookup(id)
  if (!session) return null
  const source = await (rehearsal()?.read ?? ownerReads)(session.token)
  if (!source) revoke(id)
  return lookup(id) === session ? source : null
}
async function signInPreview(data: FormData) {
  const config = hostedConfig(await headers(), true)
  const jar = await cookies()
  const pending = open(config, jar.get(hostedCookie)?.value)
  const verifying = data.has('code')
  if (verifying && !pending?.factor) redirect('/recipes?login=expired')
  let result: LoginResult | null
  try {
    result =
      verifying && pending?.factor
        ? await verifyCode(
            config.target,
            pending.token,
            pending.factor,
            String(data.get('code')).trim(),
            fetch,
          )
        : await verifiedLogin(
            config.target,
            String(data.get('email')).trim(),
            String(data.get('password')),
            fetch,
          )
    if (result) {
      const session = seal(config, result)
      jar.set(hostedCookie, session.value, { ...hostedOptions, maxAge: session.lifetime })
    }
  } catch {
    redirect('/recipes?login=offline')
  }
  if (!result) redirect('/recipes?login=failed')
  redirect('/recipes')
}
async function signIn(data: FormData) {
  'use server'
  if (hostedMode()) return signInPreview(data)
  await checkHost()
  const jar = await cookies()
  let token
  try {
    token = await (rehearsal()?.login ?? passwordLogin)(
      String(data.get('email')).trim(),
      String(data.get('password')),
    )
  } catch {
    redirect('/recipes?login=offline')
  }
  if (!token) redirect('/recipes?login=failed')
  const session = pilot()
    ? issue(token.token, token.seconds, jar.get(cookie)?.value)
    : { id: token.token, lifetime: 3600 }
  jar.set(cookie, session.id, {
    httpOnly: true,
    sameSite: 'strict',
    path: '/recipes',
    maxAge: session.lifetime,
  })
  redirect('/recipes')
}
async function signOut() {
  'use server'
  if (hostedMode()) {
    const config = hostedConfig(await headers(), true)
    const jar = await cookies()
    const session = open(config, jar.get(hostedCookie)?.value)
    jar.set(hostedCookie, '', { ...hostedOptions, maxAge: 0 })
    if (session) {
      try {
        await logout(config.target, session.token, fetch)
      } catch {
        redirect('/recipes?login=logout-offline')
      }
    }
    redirect('/recipes')
  }
  await checkHost()
  const jar = await cookies()
  if (pilot()) revoke(jar.get(cookie)?.value)
  jar.set(cookie, '', {
    httpOnly: true,
    sameSite: 'strict',
    path: '/recipes',
    maxAge: 0,
  })
  redirect('/recipes')
}
export async function KitchenBadge() {
  if (!hostedMode() && !localMode())
    return (
      <span className="sample">
        <i />
        Sample kitchen
      </span>
    )
  const id = (await cookies()).get(cookie)?.value
  const session = hostedMode()
    ? (await preview().catch(() => null))?.session
    : pilot()
      ? lookup(id)
      : undefined
  const signedIn = hostedMode() || pilot() ? !!session : !!id
  const qualifying = process.env.RG_V2_SOURCE === 'hosted-qualification'
  const enabled = process.env.RG_V2_SOURCE === 'local' && !!process.env.RG_V2_WRITE_OWNERS
  return (
    <>
      {session && (
        <SessionWatch
          key={session.version}
          version={session.version}
          expires={session.expires}
          intervalMs={hostedMode() ? 30000 : 3000}
        />
      )}
      {signedIn && <AccountNav />}
      <div className="localBadge">
        <span>{qualifying ? 'One test recipe' : enabled ? 'Test kitchen' : 'Read only'}</span>
        {signedIn && (
          <form action={signOut}>
            <button>Sign out</button>
          </form>
        )}
      </div>
    </>
  )
}
export async function Login({ status }: { status?: string | string[] }) {
  if (hostedMode()) {
    const config = hostedConfig(await headers())
    const pending = open(config, (await cookies()).get(hostedCookie)?.value)?.factor
    return (
      <form className="login" action={signIn}>
        <small>Private preview · {config.testRecipe ? 'One test recipe' : 'Read only'}</small>
        <h1>{pending ? 'Check your authenticator' : 'Open your cookbook'}</h1>
        <p>
          {pending
            ? 'Enter the six-digit code for Recipe Genie.'
            : 'Sign in with your existing Recipe Genie account. For privacy, sign in again after an hour.'}
        </p>
        {status && (
          <p role="alert">
            {status === 'offline'
              ? 'Your kitchen is unavailable. Please try again.'
              : status === 'logout-offline'
                ? 'Signed out on this device. We couldn’t confirm sign-out with the server.'
                : status === 'expired'
                  ? 'The code window has expired. Please sign in again.'
                  : pending
                    ? 'Check the latest code and try again.'
                    : 'Check your email and password and try again.'}
          </p>
        )}
        {pending ? (
          <>
            <label>
              Verification code
              <input
                name="code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                autoComplete="one-time-code"
                required
              />
            </label>
            <button>Verify</button>
            <button formAction={signOut} formNoValidate>
              Cancel
            </button>
          </>
        ) : (
          <Credentials />
        )}
      </form>
    )
  }
  return (
    <form className="login" action={signIn}>
      <small>
        Local kitchen ·{' '}
        {process.env.RG_V2_SOURCE === 'local' && process.env.RG_V2_WRITE_OWNERS
          ? 'Disposable accounts'
          : 'Read only'}
      </small>
      <h1>Open your cookbook</h1>
      <p>Use a disposable local test account. Your live kitchen is disconnected.</p>
      {status && (
        <p role="alert">
          {status === 'offline'
            ? 'The local kitchen is unavailable. Try again.'
            : 'Check your email and password and try again.'}
        </p>
      )}
      <Credentials />
    </form>
  )
}

function Credentials() {
  return (
    <>
      <label>
        Email
        <input name="email" type="email" autoComplete="username" required />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      <button>Sign in</button>
    </>
  )
}
