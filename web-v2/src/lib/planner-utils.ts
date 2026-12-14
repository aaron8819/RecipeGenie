export function toLocalNoonISOString(date: Date) {
  const d = new Date(date)
  d.setHours(12, 0, 0, 0)
  return d.toISOString()
}
export function dateKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
export function dayOf(key: string) {
  const d = new Date(key + 'T12:00:00')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || dateKey(d) !== key) throw Error('Invalid calendar day')
  return d
}
export function weekOf(date: Date, offset = 0) {
  const monday = date.getDate() - ((date.getDay() + 6) % 7) + offset * 7
  return Array.from({ length: 7 }, (_, i) =>
    dateKey(new Date(date.getFullYear(), date.getMonth(), monday + i, 12))
  )
}
export function resolveWeek(week: string, today: string) {
  try {
    if (/^(19|20|21)\d{2}-/.test(week)) return weekOf(dayOf(week))
  } catch {}
  return weekOf(dayOf(today))
}

// The private pilot kitchen follows Central time, even when SSR runs in UTC.
export function kitchenToday(now = new Date()) {
  return process.env.RG_V2_SOURCE?.startsWith('hosted-')
    ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Chicago' }).format(now)
    : dateKey(now)
}
