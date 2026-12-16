import type { CanonicalIngredient, RecipeStructure } from "@/types/database"

export type IngredientReference = {
  /** Global occurrence in ingredient-section order, or null for an ambiguous written measure. */
  ingredientIndex: number | null
  candidates?: number[]
  /** UTF-16 offsets in the original step, end exclusive. */
  start: number
  end: number
}

type Candidate = {
  index: number
  section: string
}

const preparation = new Set([
  "boneless",
  "skinless",
  "minced",
  "grated",
  "chopped",
  "diced",
  "sliced",
  "peeled",
  "crushed",
  "shredded",
  "softened",
  "melted",
  "fresh",
  "finely",
  "roughly",
  "large",
  "small",
  "medium",
  "cooked",
  "uncooked",
  "dried",
  "smashed",
  "whole",
  "overripe",
  "beaten",
  "warm",
  "cold",
  "thinly",
  "roasted",
  "toasted",
  "smoked",
  "lean",
])

// Only shorten familiar names. Arbitrary last-word matching turns e.g.
// "chicken stock" into "stock" and "garlic powder" into "powder".
const shortNames: Record<string, string> = {
  "chicken thigh": "chicken",
  "chicken breast": "chicken",
  "yellow onion": "onion",
  "red onion": "onion",
  "white onion": "onion",
  "cherry tomato": "tomato",
  "roma tomato": "tomato",
  "smoked paprika": "paprika",
  "kosher salt": "salt",
  "sea salt": "salt",
  "black pepper": "pepper",
  "ground black pepper": "pepper",

  "extra virgin olive oil": "olive oil",
  "unsalted butter": "butter",
  "all purpose flour": "flour",
  "parmesan cheese": "parmesan",
  "feta cheese": "feta",
  "granulated sugar": "sugar",
  "brown sugar": "sugar",
  "basmati rice": "rice",
  "jasmine rice": "rice",
  "white rice": "rice",
  "long grain rice": "rice",
  "orzo pasta": "orzo",
  "elbow noodle": "noodle",
  "broccoli floret": "broccoli",
  "red bell pepper": "bell pepper",

  "chicken broth": "broth",
  "vegetable broth": "broth",
  "beef broth": "broth",

  "full fat coconut milk": "coconut milk",
  "whole milk": "milk",
  "panko breadcrumb": "panko",

  "ricotta cheese": "ricotta",
  "mozzarella cheese": "mozzarella",
}

function words(text: string) {
  return Array.from(text.matchAll(/[\p{L}]+/gu), (match) => ({
    word: match[0]
      .toLowerCase()
      .replace(/oes$/, "o")
      .replace(/ies$/, "y")
      .replace(/([^su])s$/, "$1"),
    start: match.index,
    end: match.index + match[0].length,
  }))
}

function sectionKey(label: string | null) {
  return (
    label
      ?.trim()
      .toLowerCase()
      .replace(/^for (the )?/, "") ?? ""
  )
}

function names(ingredient: CanonicalIngredient) {
  const tokens = words(ingredient.item.replace(/^boneless,\s*/i, "").split(/[,(]/)[0]).map(
    (token) => token.word
  )
  const full = tokens.join(" ")
  const plain = tokens.filter((word) => !preparation.has(word)).join(" ")
  const result = new Set([full, plain])
  if (plain.endsWith(" oil")) result.add("oil")
  if (plain.endsWith(" teriyaki sauce")) result.add("teriyaki sauce")
  if (plain.endsWith(" kosher salt")) {
    result.add("kosher salt")
    result.add("salt")
  }
  let alias = plain
  while (Object.hasOwn(shortNames, alias)) {
    alias = shortNames[alias]
    result.add(alias)
  }
  result.delete("")
  return result
}

const compoundSuffix =
  /^(oil|powder|juice|zest|stock|broth|paste|sauce|extract|flour|milk|butter|syrup|vinegar|seed|salt|pepper|water|cream|seasoning|mixture|marinade|dressing|batter|dough|bath|slurry|cooker|wedge|blend|white|yolk|noodle|flake)$/

export function hasCompoundSuffix(after: string) {
  const suffix = after.match(/^[\s-]+(\p{L}+)/u)
  return !!suffix && compoundSuffix.test(words(suffix[1])[0].word)
}

export function findInstructionIngredients(recipe: RecipeStructure) {
  const index = new Map<string, Candidate[]>()
  const components = new Set<string>()
  let ordinal = 0
  let longest = 0
  for (const section of recipe.ingredientSections) {
    const key = sectionKey(section.label)
    if (/\b(sauce|dressing|marinade|salad|mixture)$/.test(key)) components.add(key)
    for (const ingredient of section.ingredients) {
      for (const name of names(ingredient)) {
        const entries = index.get(name) ?? []
        entries.push({ index: ordinal, section: sectionKey(section.label) })
        index.set(name, entries)
        longest = Math.max(longest, name.split(" ").length)
      }
      ordinal++
    }
  }

  const componentNames = [...components]
  function find(text: string, label: string | null) {
    const tokens = words(text)
    const matches: { start: number; end: number; choices: Candidate[] }[] = []
    // A short lead-in such as "Make the sauce:" supplies context, not a use.
    const heading = text.match(/^([^.!?;:\n]{1,55}):\s+/)
    const section =
      sectionKey(label) ||
      sectionKey(heading?.[1] ?? null).replace(/^(?:make|prepare|cook|mix|assemble) (?:the )?/, "")
    const body = heading?.[0].length ?? 0
    const lower = text.toLowerCase()
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].start < body) continue
      const component = componentNames.find(
        (name) =>
          lower.startsWith(name, tokens[i].start) &&
          !/[a-z]/.test(lower[tokens[i].start + name.length] ?? "")
      )
      if (component) {
        const stop = tokens[i].start + component.length
        while (tokens[i + 1]?.start < stop) i++
        continue
      }
      let phrase = ""
      let match: { last: number; candidates: Candidate[] } | undefined
      for (let j = i; j < tokens.length && j - i < longest; j++) {
        if (j > i && !/^[\s-]+$/.test(text.slice(tokens[j - 1].end, tokens[j].start))) break
        phrase += (phrase ? " " : "") + tokens[j].word
        const candidates = index.get(phrase)
        if (candidates) match = { last: j, candidates }
      }
      if (!match) continue
      const { last, candidates } = match
      const end = tokens[last].end
      if (hasCompoundSuffix(text.slice(end))) {
        i = last
        continue
      }
      const local = section ? candidates.filter((c) => c.section === section) : []
      const choices = local.length ? local : candidates
      let first = i
      while (
        first > 0 &&
        tokens[first - 1].start > body &&
        preparation.has(tokens[first - 1].word) &&
        /^\s+$/.test(text.slice(tokens[first - 1].end, tokens[first].start))
      )
        first--
      const start = tokens[first].start
      const before = text.slice(body, start)
      // Do not let the tail of an unrelated name consume the first use.
      if (
        /\b(?:chipotle|bell|cayenne|jalapeño|red|white|green)\s+$/i.test(before) &&
        tokens[i].word === "pepper"
      )
        continue
      if (
        /\b(?:sesame|avocado|coconut|chili|neutral|olive|vegetable)\s+$/i.test(before) &&
        tokens[i].word === "oil"
      )
        continue
      if (
        /\b(?:pickled|charred|sautéed|roasted)\s+$/i.test(before) &&
        choices.length === 1 &&
        !section
      )
        continue
      matches.push({ start, end, choices })
      i = last
    }

    // Disambiguate only within a single component. Two different unique
    // neighbors must agree, and even then there must be one local occurrence.
    const anchors = matches.filter((m) => m.choices.length === 1).map((m) => m.choices[0])
    const sections = new Set(anchors.map((a) => a.section))
    const context =
      sections.size === 1 &&
      new Set(anchors.map((a) => a.index)).size >= 2 &&
      !/[.!?;]\s+\p{L}/u.test(text.slice(body))
        ? anchors[0].section
        : ""
    const references: IngredientReference[] = []
    for (const { start, end, choices } of matches) {
      const scoped =
        context && choices.length > 1 ? choices.filter((c) => c.section === context) : choices
      const selected = scoped.length === 1 ? scoped[0].index : null
      references.push({
        ingredientIndex: selected,
        start,
        end,
        candidates: selected === null ? choices.map((c) => c.index) : undefined,
      })
    }
    return { text, references }
  }

  return recipe.instructionSections.map(({ label, steps }) => ({
    label,
    steps: steps.map((text) => find(text, label)),
  }))
}
