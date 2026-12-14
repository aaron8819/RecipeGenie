import 'server-only'
import { hostedReadOnly, verifiedLogin, SessionRejected, type Target } from './hosted-readonly'

// Only a Node test preload can supply this in-memory service. Never default to fetch.
export function rehearsal() {
  if (
    process.env.RG_V2_SOURCE !== 'local-readonly' ||
    process.env.RG_V2_LOCAL_KEY !== 'sb_publishable_rehearsal'
  )
    return null
  const service = (
    globalThis as typeof globalThis & { rgRehearsal?: { target: Target; send: typeof fetch } }
  ).rgRehearsal
  if (!service) throw Error('Missing simulated service')
  const { target, send } = service
  return {
    login: (email: string, password: string) => verifiedLogin(target, email, password, send),
    async read(token: string) {
      try {
        return await hostedReadOnly(target, token, send)
      } catch (error) {
        if (error instanceof SessionRejected) return null
        throw error
      }
    },
  }
}
