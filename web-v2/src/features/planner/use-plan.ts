'use client'
import { useState, useSyncExternalStore } from 'react'
import { dateKey } from '../../lib/planner-utils'
import { decodePlan, storageKey, update, type Plan, type Change } from './plan'
function subscribe(refresh: () => void) {
  window.addEventListener('storage', refresh)
  window.addEventListener('sample-plan', refresh)
  window.addEventListener('pageshow', refresh)
  const timer = window.setInterval(refresh, 30000)
  return () => {
    window.removeEventListener('storage', refresh)
    window.removeEventListener('sample-plan', refresh)
    window.removeEventListener('pageshow', refresh)
    clearInterval(timer)
  }
}
const serverSnapshot = () => undefined
function snapshot() {
  try {
    return localStorage.getItem(storageKey) ?? ''
  } catch {
    return '!'
  }
}
function todayKey() {
  return dateKey(new Date())
}
export function usePlan() {
  const raw = useSyncExternalStore(subscribe, snapshot, serverSnapshot)
  const today = useSyncExternalStore(subscribe, todayKey, serverSnapshot)
  const [last, setLast] = useState<{ before: string; after: string; message: string } | null>(null)
  const [error, setError] = useState('')
  let plan: Plan
  try {
    plan = decodePlan(raw ?? null)
  } catch {
    return {
      error: 'The plan on this device is unavailable. Your saved data has been left in place.',
    } as const
  }
  if (!today || raw === undefined) return { error: '' } as const
  function save(previous: string, value: string) {
    if (snapshot() !== previous) throw Error('Your plan changed in another tab. Please try again.')
    try {
      localStorage.setItem(storageKey, value)
    } catch {
      throw Error('Unable to save on this device. Check browser storage.')
    }
    window.dispatchEvent(new Event('sample-plan'))
  }
  function change(action: Change, message: string) {
    try {
      const after = JSON.stringify(update(plan, action, todayKey()))
      save(raw!, after)
      setLast({ before: raw!, after, message })
      setError('')
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }
  function undo() {
    if (!last) return
    try {
      save(last.after, last.before || '{}')
      setLast(null)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return {
    plan,
    today,
    change,
    undo,
    dismiss: () => {
      setLast(null)
      setError('')
    },
    message: last?.after === raw ? last.message : '',
    error,
  } as const
}
