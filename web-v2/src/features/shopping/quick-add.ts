import keywords from './keywords.json'

// Grocery vocabulary adapted from Recipe Genie's category data at 9d370e3.
// Keep the old aisle strings readable in browser-saved lists.
export const aisles = [...Object.keys(keywords), 'Other']

export function nameKey(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}
function words(value: string) {
  return nameKey(value)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim()
}
const phrases = Object.entries(keywords)
  .flatMap(([aisle, names]) => names.map((name) => ({ aisle, phrase: ' ' + words(name) + ' ' })))
  .sort((a, b) => b.phrase.length - a.phrase.length)

export function aisleFor(name: string, preferences: Record<string, string> = {}) {
  const key = nameKey(name)
  if (Object.hasOwn(preferences, key) && preferences[key]) return preferences[key]
  const value = ' ' + words(name) + ' '
  if (value.includes(' frozen ')) return 'Frozen'
  return phrases.find((p) => value.includes(p.phrase))?.aisle ?? 'Pantry & spices'
}

// Only consume an unambiguous leading amount. Leave product names like 2% milk intact.
const amountPattern =
  /^((?:\d+\s+\d+\/\d+|\d+\/\d+|\d*[¼½¾⅓⅔⅛⅜⅝⅞]|\d+(?:\.\d+)?)(?:\s*(?:lbs?|pounds?|oz|ounces?|kgs?|grams?|g|ml|liters?|l|gallons?|gal|pints?|quarts?|cups?|tsp|tbsp|bags?|box(?:es)?|cans?|jars?|bottles?|cartons?|packs?|bunches|bunch|dozen|heads?|cloves?|loaves|loaf|rolls?))?)\s+(?:of\s+)?(.+)$/i

export function parseItem(text: string) {
  const trimmed = text
    .trim()
    .replace(/^(?:[-*•□☐]|\[ \])\s+/, '')
    .trim()
  const match = amountPattern.exec(trimmed)
  return { name: match?.[2] ?? trimmed, amount: match?.[1] ?? '' }
}

export function parseDraft(
  draft: string,
  existing: string[],
  preferences?: Record<string, string>
) {
  const seen = new Set(existing.map(nameKey))
  const added = []
  const duplicates: string[] = []
  for (const part of draft.split(/[,\r\n]+/)) {
    const { name, amount } = parseItem(part)
    if (!name) continue
    const key = nameKey(name)
    if (seen.has(key)) {
      duplicates.push(name)
      continue
    }
    seen.add(key)
    added.push({ name, amount, aisle: aisleFor(name, preferences) })
  }
  return { added, duplicates }
}
