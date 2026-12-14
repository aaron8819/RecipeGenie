import { rehearsal } from './rehearsal'
import { AccountNav } from '@/app/kitchen-switch'
import 'server-only'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { localMode, ownerReads, passwordLogin } from './local'
import { issue, lookup, revoke } from './pilot-session'
import { SessionWatch } from './session-watch'
const cookie = 'rg-v2-local'
function pilot() {
  return process.env.RG_V2_SOURCE === 'local-readonly'
}
export async function pilotStatus() {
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
async function signIn(data: FormData) {
  'use server'
  await checkHost()
  const jar = await cookies()
  let token
  try {
    token = await (rehearsal()?.login ?? passwordLogin)(
      String(data.get('email')).trim(),
      String(data.get('password'))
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
  if (!localMode())
    return (
      <span className="sample">
        <i />
        Sample kitchen
      </span>
    )
  const id = (await cookies()).get(cookie)?.value
  const session = pilot() ? lookup(id) : undefined
  const signedIn = pilot() ? !!session : !!id
  const enabled = process.env.RG_V2_SOURCE === 'local' && !!process.env.RG_V2_WRITE_OWNERS
  return (
    <>
      {session && (
        <SessionWatch key={session.version} version={session.version} expires={session.expires} />
      )}
      {signedIn && <AccountNav />}
      <div className="localBadge">
        <span>{enabled ? 'Test kitchen' : 'Read only'}</span>
        {signedIn && (
          <form action={signOut}>
            <button>Sign out</button>
          </form>
        )}
      </div>
    </>
  )
}
export function Login({ status }: { status?: string | string[] }) {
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
      <label>
        Email
        <input name="email" type="email" autoComplete="username" required />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      <button>Sign in</button>
    </form>
  )
}
