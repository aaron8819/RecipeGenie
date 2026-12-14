'use client'
import { useState, useSyncExternalStore } from 'react'
import { decode, type Basket } from './list'
const key = 'recipe-genie:sample:shopping:v1'
function snapshot() {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return '!'
  }
}
function subscribe(refresh: () => void) {
  window.addEventListener('storage', refresh)
  window.addEventListener('shopping-change', refresh)
  return () => {
    window.removeEventListener('storage', refresh)
    window.removeEventListener('shopping-change', refresh)
  }
}
function server() {
  return undefined
}
export function useBasket() {
  const raw = useSyncExternalStore(subscribe, snapshot, server)
  const [error, setError] = useState('')
  const [last, setLast] = useState<{ before: string; after: string; message: string } | null>(null)
  if (raw === undefined) return { error: '' }
  let basket: Basket
  try {
    basket = decode(raw)
  } catch {
    return { error: 'Saved shopping data is unavailable. Your list has been left untouched.' }
  }
  function write(value: string) {
    if (snapshot() !== raw) {
      setError('Your list changed in another tab. Please try again.')
      return false
    }
    try {
      localStorage.setItem(key, value)
    } catch {
      setError('Storage unavailable. Your change was not saved.')
      return false
    }
    setError('')
    window.dispatchEvent(new Event('shopping-change'))
    return true
  }
  function save(next: Basket, message: string) {
    const after = JSON.stringify(next)
    if (!write(after)) return false
    setLast({ before: raw!, after, message })
    return true
  }
  const notice = last?.after === raw ? last : null
  return {
    basket,
    save,
    error,
    message: notice?.message,
    undo: () => {
      if (notice && write(notice.before)) setLast(null)
    },
    dismiss: () => {
      setLast(null)
      setError('')
    },
  }
}
