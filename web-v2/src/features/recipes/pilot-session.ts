// Single-process disposable pilot only. Never persist credentials to disk.
type Session = { token: string; expires: number; version: string }
const runtime = globalThis as typeof globalThis & { rgPilotSessions?: Map<string, Session> }
const sessions = (runtime.rgPilotSessions ??= new Map<string, Session>())
export function revoke(id?: string) {
  if (id) sessions.delete(id)
}
export function lookup(id?: string) {
  if (!id) return
  const entry = sessions.get(id)
  if (entry && entry.expires > Date.now()) return entry
  revoke(id)
}
export function issue(token: string, seconds: number, previous?: string) {
  if (!token || !Number.isSafeInteger(seconds) || seconds <= 0)
    throw Error('Invalid session lifetime')
  revoke(previous)
  for (const id of sessions.keys()) lookup(id)
  if (sessions.size >= 32) throw Error('Too many disposable sessions')
  const id = crypto.randomUUID()
  const lifetime = Math.min(3600, seconds)
  sessions.set(id, { token, expires: Date.now() + lifetime * 1000, version: crypto.randomUUID() })
  return { id, lifetime }
}
