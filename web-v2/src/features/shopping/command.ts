'use server'
import { cookbook } from '../recipes/session'
export type Action =
  | { kind: 'stock' | 'add'; text: string }
  | { kind: 'check' | 'pantry' | 'removeStock' | 'detach'; id: string }
  | { kind: 'complete' | 'undoClear' }
  | {
      kind: 'meals'
      choices: Record<string, number[]>
      week: string
      ids: string[]
      versions: Record<string, string>
      scale: number
    }
export async function saveGroceries(owner: string, revision: number, action: Action) {
  const source = await cookbook()
  if (!source || !('shopping' in source) || !source.writable || source.owner !== owner)
    throw Error('Kitchen changed')
  const res = await source.shopping({ ...action, revision })
  if (!res.ok) throw Error('List changed')
  const { count, skipped } = await res.json()
  if (!Number.isInteger(count) || !Number.isInteger(skipped)) throw Error('Unconfirmed')
  return { count: Number(count), skipped: Number(skipped) }
}
