'use client'
import { useEffect } from 'react'
export function SessionWatch({
  version,
  expires,
  intervalMs,
}: {
  version: string
  expires: number
  intervalMs: number
}) {
  useEffect(() => {
    let active = true
    let checking = false
    const hide = () => {
      document.body.hidden = true
    }
    const leave = () => {
      if (!active) return
      active = false
      hide()
      location.replace('/recipes')
    }
    async function check() {
      if (!active || checking || document.hidden) return
      checking = true
      try {
        const res = await fetch('/recipes/session', {
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        })
        if (!active) return
        if (!res.ok || (await res.json()).version !== version) return leave()
        if (active && !document.hidden) document.body.hidden = false
      } catch {
        leave()
      } finally {
        checking = false
      }
    }
    function visibility() {
      if (document.hidden) hide()
      else void check()
    }
    const timer = setTimeout(leave, Math.max(0, expires - Date.now()))
    const interval = setInterval(check, intervalMs)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', check)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      active = false
      clearTimeout(timer)
      clearInterval(interval)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', visibility)
      document.body.hidden = false
    }
  }, [expires, version, intervalMs])
  return null
}
