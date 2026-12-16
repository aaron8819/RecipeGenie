import { useEffect, useState } from "react"
import { Sun } from "lucide-react"

export function CookingWakeLock() {
  const [request, setRequest] = useState(1)
  const [active, setActive] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!request || !navigator.wakeLock) return
    let lock: WakeLockSentinel | undefined
    let disposed = false
    let requesting = false
    async function acquire() {
      if (document.visibilityState !== "visible" || requesting || (lock && !lock.released)) return
      requesting = true
      try {
        const token = await navigator.wakeLock.request("screen")
        if (disposed || document.hidden) {
          await token.release()
          return
        }
        lock = token
        setActive(true)
        setFailed(false)
        token.addEventListener(
          "release",
          () => {
            if (!disposed && token === lock) setActive(false)
          },
          { once: true }
        )
      } catch {
        if (!disposed) setFailed(true)
      } finally {
        requesting = false
      }
    }
    void acquire()
    document.addEventListener("visibilitychange", acquire)
    return () => {
      disposed = true
      document.removeEventListener("visibilitychange", acquire)
      void lock?.release().catch(() => {})
    }
  }, [request])
  if (typeof navigator === "undefined" || !navigator.wakeLock) return null
  return (
    <button
      aria-pressed={active}
      onClick={() => {
        setActive(false)
        setFailed(false)
        setRequest((n) => (active ? 0 : n + 1))
      }}
    >
      <Sun aria-hidden />
      {active ? "Screen awake" : failed ? "Wake unavailable" : "Keep awake"}
    </button>
  )
}
