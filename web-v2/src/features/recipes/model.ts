import type { Measure } from '../../domain/quantities/quantity'
export type Summary = {
  id: string
  name: string
  category: string
  tags: string[]
  minutes: number | null
  favorite: boolean
  yield: number
  kind: 'servings' | 'pieces'
  photo: number | null
  lastMade: string | null
  timesMade: number
}
export type Ingredient = {
  name: string
  measure: Measure
  alternatives?: string[]
  stored?: Record<string, unknown>
}
export type Recipe = Summary & {
  authoredYield?: boolean
  source?: string
  revision: string
  description: string
  notes: string[]
  ingredients: { label: string | null; items: Ingredient[] }[]
  method: { label: string | null; steps: string[] }[]
}
export function yieldLabel(r: Pick<Summary, 'kind' | 'yield'>, count = r.yield) {
  return count + ' ' + (count === 1 ? r.kind.slice(0, -1) : r.kind)
}
