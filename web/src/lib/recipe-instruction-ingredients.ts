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
  "raw",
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
  "flank steak": "steak",
  "skirt steak": "steak",
  "soy sauce": "soy",
  "oyster sauce": "oyster",
  "hoisin sauce": "hoisin",
  "rice vinegar": "vinegar",
  "monterey jack cheese": "monterey jack",
  "ground chicken": "chicken",
  "ground beef": "ground meat",
  "sheet lasagna noodle": "lasagna noodle",
  "lasagna noodle": "noodle",
  "thai red curry paste": "red curry paste",
  "thai green curry paste": "green curry paste",
  "low sodium chicken broth": "chicken broth",
  "low sodium vegetable broth": "vegetable broth",
  "packet chicken fajita seasoning": "chicken fajita seasoning",
  "vanilla extract": "vanilla",
  "ground cinnamon": "cinnamon",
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
  const item = ingredient.item
    .replace(/^boneless,\s*/i, "")
    .replace(/^\(\d+(?:\.\d+)?\s*(?:oz|g|ml)\)\s*/i, "")
    .replace(/\s+\d+\s*[-–]\s*\d+\s*°?[FC]$/i, "")
  const tokens = words(item.split(/[,(]/)[0]).map((token) => token.word)
  const full = tokens.join(" ")
  const plain = tokens.filter((word) => !preparation.has(word)).join(" ")
  const result = new Set([full, plain])
  if (plain === "garlic clove") result.add("garlic")
  if (plain === "bell pepper") result.add("peppers")
  if (plain.endsWith(" cheese blend")) result.add("cheese")
  if (plain.endsWith(" oil")) result.add("oil")
  const curry = plain.match(/\b(?:green|red|yellow) curry paste$/)
  if (curry) {
    result.add(curry[0])
    result.add("curry paste")
  }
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
  const ingredients = recipe.ingredientSections.flatMap((section) => section.ingredients)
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
  const labels = recipe.ingredientSections.map((s) => sectionKey(s.label)).filter(Boolean)
  // A component can be named in prose even when instructions are ungrouped.
  function namedSection(text: string) {
    const rice = labels.filter((l) => /\brice$/.test(l))
    if (rice.length === 1 && /\b(?:mix|stir|toss) (?:the )?(?:cooked )?rice with\b/i.test(text))
      return rice[0]
    const cue =
      /^(?:make|prepare|mix) (?:the )?(streusel|topping|filling|marinade|dressing|sauce)\b|\bfor the (ribbon|streusel|topping|filling|marinade|dressing|sauce)\b/i.exec(
        text
      )
    if (!cue) return ""
    const word = (cue[1] || cue[2]).toLowerCase()
    const matches = labels.filter((label) => label.split(" ").includes(word))
    return matches.length === 1 ? matches[0] : ""
  }
  function find(text: string, label: string | null) {
    const tokens = words(text)
    const matches: { start: number; end: number; choices: Candidate[] }[] = []
    // A short lead-in such as "Make the sauce:" supplies context, not a use.
    const heading = text.match(/^([^.!?;:\n]{1,55}):\s+/)
    const headingKey = sectionKey(heading?.[1] ?? null).replace(
      /^(?:make|prepare|cook|mix|assemble) (?:the )?/,
      ""
    )
    const sentences = Array.from(text.matchAll(/.+?(?:[.!?;]\s+|$)/gs), (match) => ({
      end: match.index + match[0].length,
      pickle:
        labels.length > 1 &&
        /\b(?:toss|mix|combine) (?:thinly sliced )?(?:red )?onions? with [^.!?;]*(?:lemon|lime) juice\b[^.!?;]*[.;]\s*$/i.test(
          match[0]
        ) &&
        /^let sit\b/i.test(text.slice(match.index + match[0].length)),
      section: sectionKey(label) || namedSection(match[0].trim()) || headingKey,
    }))
    let sentenceIndex = 0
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
        const candidates = index.get(
          phrase === "pepper" && /s$/i.test(text.slice(tokens[j].start, tokens[j].end))
            ? "peppers"
            : phrase
        )
        if (candidates) match = { last: j, candidates }
      }
      if (!match) continue
      const { last, candidates } = match
      const end = tokens[last].end
      if (
        hasCompoundSuffix(text.slice(end)) ||
        (tokens[last].word === "steak" &&
          /^[\s-]+(?:fries|fry|seasonings?|knives|knife|rub)\b/i.test(text.slice(end)))
      ) {
        i = last
        continue
      }
      // An ungrouped step can prepare multiple components in separate sentences.
      while (sentences[sentenceIndex]?.end < end) sentenceIndex++
      const section = sentences[sentenceIndex]?.section
      const local = section ? candidates.filter((c) => c.section === section) : []
      let choices = local.length ? local : candidates
      if (sentences[sentenceIndex]?.pickle && !local.length) {
        choices = candidates.filter((c) => /\bpickled? onions?\b/.test(c.section))
        if (!choices.length) continue
      }
      // Bare sauce aliases are only safe in an ingredient enumeration.
      if (/^(?:soy|oyster|hoisin)$/.test(tokens[i].word) && i === last) {
        const tail = text.slice(end)
        const previous = matches.at(-1)
        const followsIngredient =
          previous && /^\s+and\s+$/i.test(text.slice(previous.end, tokens[i].start))
        const inList =
          /^\s*(?:,|and\b)/i.test(tail) ||
          ((followsIngredient || /,\s*(?:and\s+)?$/i.test(text.slice(0, tokens[i].start))) &&
            /^(?:[.;]|$)/.test(tail))
        if (!inList || /s$/i.test(text.slice(tokens[i].start, end))) {
          choices = choices.filter((c) => !/\bsauce\b/i.test(ingredients[c.index].item))
          if (!choices.length) continue
        }
      }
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
      const mention = text.slice(start, end)
      // Don't match the tail of a differently colored curry paste.
      if (/^curry paste$/i.test(mention) && /\b(?:red|green|yellow)\s+$/i.test(before)) continue
      if (/^vinegar$/i.test(mention) && /\b(?:balsamic|cider|wine|white|malt)\s+$/i.test(before))
        continue
      const conflict = /\bcooked\b/i.test(mention)
        ? /\b(?:raw|uncooked)\b/i
        : /\b(?:raw|uncooked)\b/i.test(mention)
        ? /\bcooked\b/i
        : null
      const compatible = conflict
        ? choices.filter(({ index }) => {
            const ingredient = ingredients[index]
            return !conflict.test(ingredient.item + " " + (ingredient.modifier ?? ""))
          })
        : choices
      if (compatible.length) matches.push({ start, end, choices: compatible })
      i = last
    }

    // Disambiguate only within a single component. Two different unique
    // neighbors must agree, and even then there must be one local occurrence.
    const references: IngredientReference[] = []
    for (const { start, end, choices } of matches) {
      const anchors =
        choices.length === 1
          ? []
          : matches
              .filter(
                (m) =>
                  m.choices.length === 1 &&
                  !/[.!?;]\s+\p{L}/u.test(
                    text.slice(Math.min(start, m.start), Math.max(start, m.start))
                  )
              )
              .map((m) => m.choices[0])
      const counts = new Map<string, Set<number>>()
      for (const { section, index } of anchors) {
        const ids = counts.get(section) ?? new Set<number>()
        ids.add(index)
        counts.set(section, ids)
      }
      const supported = choices.filter((c) => (counts.get(c.section)?.size ?? 0) >= 2)
      const selected =
        choices.length === 1
          ? choices[0].index
          : supported.length === 1 && supported[0].section
          ? supported[0].index
          : null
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
