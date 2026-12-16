import type { CanonicalIngredient, RationalV1, RecipeStructure } from "@/types/database"
import { getIngredientDisplayUnit } from "./ingredient-units"
import {
  findInstructionIngredients,
  hasCompoundSuffix,
  type IngredientReference,
} from "./recipe-instruction-ingredients"
import {
  formatRecipeQuantity,
  multiplyRationals,
  parseIngredientQuantityPrefix,
  type ParsedIngredientQuantityPrefix,
  parseQuantityV1,
  parseRationalLexeme,
  RecipeQuantityScaleError,
  remainingRecipeAmount,
  resolveIngredientQuantity,
} from "./recipe-quantity"

type Measurement = {
  kind: "explicit" | "whole" | "fraction" | "remaining"
  start: number
  end?: number
  ingredient: CanonicalIngredient
}

export type InstructionStep = {
  text: string
  references: (IngredientReference & { measurement?: Measurement; alternate?: Measurement })[]
}

const relative =
  /(?<!\S)(half|(?:a|one) third|(?:a|one) quarter|[¼½¾⅓⅔]|[1-9]\/\d+|remaining|rest of|remainder of)(?: of)?(?: the)?\s+$/i
const uncertain =
  /\b(?:some|more|extra|another|additional|reserved|prepared|remaining|divided|a|an|one|two|three|few|little|pinch|dash|splash|drizzle|handful|portion|part|thirds?|quarters?|rest|half|to taste|as needed|of|with some)(?: of)?(?: the)?\s+$/i
// Restrict inferred totals to a noun slot, not the tail of an unrelated
// compound ("almond milk", "garlic salt") or an unknown unit ("a knob of").
const nounSlot =
  /(?:(?:^|:\s+)[\p{L}-]+|[,;:(]|\b(?:cube|mash|add|adding|mix|stir|whisk|pour|fold|blend|beat|combine|cook|fry|sauté|saut\u00C3\u00A9|simmer|bring|place|layer|spread|scatter|sprinkle|drizzle|toss|use|heat|melt|slice|squeeze|chop|serve|top|garnish|and|with|in|into|on|over|to|from|through|plus|together|between|under|around|then|the))\s+$/iu
const numberStart = /(?:^|[\s,(])(?=[\d¼-¾⅐-⅞]|about\b|approx(?:imately)?\.?\s)/gi

// Only accept a complete adjacent measure. Never search-and-replace numbers in a step.
function adjacent(prefix: string) {
  const packageCount = /\b(a|an|\d+)\s+(\d+)-([a-z]+)\s+(can|jar|bag|box|package)s?\s+of\s+$/i.exec(
    prefix
  )
  if (packageCount) {
    const [, count, size, unit, type] = packageCount
    const parsed = parseIngredientQuantityPrefix(
      (/^\d+$/.test(count) ? count : "1") + " (" + size + " " + unit + ") " + type
    )
    if (parsed?.packageV1) return { start: packageCount.index, parsed }
  }
  const tail = prefix.slice(-96)
  const offset = prefix.length - tail.length
  for (const match of tail.matchAll(numberStart)) {
    const start = offset + match.index + match[0].length
    if (offset && start === offset) continue
    const value = prefix
      .slice(start)
      .trim()
      .replace(/\s+of(?: the)?$/i, "")
    const parsed = parseIngredientQuantityPrefix(value)
    if (!parsed || parsed.rest || parsed.confidence !== "high") continue
    if (/(?:[\d./–—-]|\d\s+to|\bstep|\bfor|\bat)\s*$/i.test(prefix.slice(0, start))) return
    return { start, parsed }
  }
}

// These amounts belong to the text even when several ingredient occurrences
// share a name. A parenthetical amount replaces only the text inside the brackets.
type WrittenAmount = {
  start: number
  end?: number
  parsed: ParsedIngredientQuantityPrefix
  trailingUnit?: string
}

function parenthetical(text: string, ref: IngredientReference): WrittenAmount | undefined {
  const after = text.slice(ref.end)
  if (/^\s+at a time\b/i.test(after)) return
  const paren = after.match(/^\s*\(\s*([^()]{1,48})\)/)
  if (paren) {
    const parsed = parseIngredientQuantityPrefix(paren[1])
    if (parsed?.authoredUnit && !parsed.rest && parsed.confidence === "high") {
      const start = ref.end + paren[0].indexOf("(") + 1
      return { start, end: ref.end + paren[0].length - 1, parsed }
    }
  }
}

// Per-item quantities and technique increments are independent of yield.
function fixedAmount(text: string, ref: IngredientReference) {
  const before =
    text
      .slice(0, ref.start)
      .split(/[;!?]|\.(?!\d)/)
      .at(-1) ?? ""
  const after = text.slice(ref.end)
  return (
    /^\s*(?:\([^)]{1,48}\)\s*)?,?\s*(?:at a time|per\b|each\b|(?:to|into|on|in|for|over)\s+each\b)/i.test(
      after
    ) ||
    /\b(?:for each|per)\s+(?:serving|portion|person|bowl|plate|batch|piece|pan|tortilla)\b/i.test(
      before
    )
  )
}

function writtenAmount(text: string, ref: IngredientReference): WrittenAmount | undefined {
  const after = text.slice(ref.end)
  const prefix = text.slice(0, ref.start)
  const implicitOne = /\bremaining\s+(tablespoon|teaspoon|cup)\s+$/i.exec(prefix)
  if (implicitOne) {
    const parsed = parseIngredientQuantityPrefix("1 " + implicitOne[1])
    if (parsed) return { start: prefix.lastIndexOf(implicitOne[1]), parsed }
  }
  const amount = adjacent(prefix)
  if (!amount) return
  const trailing = !amount.parsed.authoredUnit && after.match(/^\s+(cloves?|slices?|sprigs?)\b/i)
  if (trailing) return { ...amount, trailingUnit: trailing[1] }
  return amount
}

function explicitMeasurement(item: string, amount: WrittenAmount): Measurement {
  const { quantityV1, authoredUnit, packageV1 } = amount.parsed
  return {
    kind: "explicit",
    start: amount.start,
    end: amount.end,
    ingredient: { item, amount: null, unit: authoredUnit, quantityV1, packageV1 },
  }
}

function portion(value: RationalV1, unit: string, item: string): CanonicalIngredient {
  const text =
    value.denominator === "1" ? value.numerator : value.numerator + "/" + value.denominator
  return { item, unit, amount: null, quantityV1: parseQuantityV1(text, "legacy-synthesized") }
}

type Use = {
  step: InstructionStep
  ref: InstructionStep["references"][number]
  prefix: string
  amount: WrittenAmount | undefined
  uncertainBalance: boolean
  fixed: boolean
  part: RegExpMatchArray | null
}

function allocate(ingredient: CanonicalIngredient, uses: Use[], ambiguousPortion: boolean) {
  const { quantity, authoredUnit, packageV1 } = resolveIngredientQuantity(ingredient)
  const unit = getIngredientDisplayUnit(authoredUnit)
  const total =
    quantity?.kind === "exact" && !quantity.qualifier && !packageV1 ? quantity.value : null
  let balance = total
  const repeated =
    uses.length > 1 &&
    (uses.some(({ step }) => /\brepeat(?:ing)?\b/i.test(step.text)) ||
      uses
        .slice(1)
        .some(({ prefix }) => /\b(?:garnish|finish with|top with)\b[^.;]*$/i.test(prefix)) ||
      (/\b(?:garlic|zest|oil|butter|salt|pepper)\b/i.test(ingredient.item) &&
        uses
          .slice(1)
          .some(
            ({ prefix }) =>
              /\b(?:add|mix|stir|sear|toss|blend|heat|toast)\b[^.;]*$/i.test(prefix) &&
              !/\b(?:to|into) the $/i.test(prefix)
          )))
  const divided =
    repeated ||
    /\bdivided\b/i.test(
      [ingredient.item, ingredient.modifier, ingredient.originalText].join(" ")
    ) ||
    uses.some(
      (use) =>
        use.amount || use.part || /\b(?:more|some|another|extra|reserved)\s+$/i.test(use.prefix)
    )

  for (const [i, { ref, prefix, amount, part, step, uncertainBalance, fixed }] of uses.entries()) {
    if (fixed) {
      balance = null
      continue
    }
    if (uncertainBalance) balance = null
    const after = step.text.slice(ref.end)
    if (
      amount &&
      !(
        part &&
        part.index === amount.start &&
        /\bof\b/i.test(part[0]) &&
        !amount.parsed.authoredUnit
      )
    ) {
      const { parsed } = amount
      const { quantityV1, authoredUnit, packageV1 } = parsed
      const usedUnit = amount.trailingUnit ?? authoredUnit
      if (!usedUnit && unit) {
        balance = null
        continue
      }
      ref.measurement = explicitMeasurement(ingredient.item, amount)
      balance =
        balance && quantityV1.kind === "exact" && !quantityV1.qualifier && !packageV1
          ? remainingRecipeAmount(balance, unit, quantityV1.value, usedUnit)
          : null
      continue
    }

    if (
      part &&
      total &&
      balance &&
      !/(?:\bhalf|\bquarter|\bthird|\bof|\band a)\s+(?:the\s+)?$/i.test(prefix.slice(0, part.index))
    ) {
      const phrase = part[1].toLowerCase()
      const remainder = ["remaining", "rest of", "remainder of"].includes(phrase)
      const fraction = parseRationalLexeme(
        phrase === "half"
          ? "1/2"
          : phrase.endsWith("third")
          ? "1/3"
          : phrase.endsWith("quarter")
          ? "1/4"
          : phrase
      )
      const value = remainder ? balance : fraction && multiplyRationals(total, fraction)
      if (!value || (remainder && i === 0)) {
        balance = null
        continue
      }
      const next = remainingRecipeAmount(balance, unit, value, unit)
      const exhausted =
        value.numerator === balance.numerator && value.denominator === balance.denominator
      if (next || exhausted) {
        ref.measurement = {
          start: prefix.length - part[0].length,
          kind: remainder ? "remaining" : "fraction",
          ingredient: portion(value, unit, ingredient.item),
        }
        balance = next
        continue
      }
    }

    // An unmeasured use makes a future remainder unknowable. Repeated mentions
    // (e.g. "slice the chicken") are still linked, never allocated a second total.
    balance = null
    const context = prefix.replace(/\(\s*$/, "")
    if (i || divided || ambiguousPortion || !nounSlot.test(context) || uncertain.test(context))
      continue
    if (
      /[\d¼-¾⅐-⅞]\S*(?:\s+\w+){0,2}\s*$/.test(prefix) ||
      /^\s+(?:to taste|as needed|as desired)\b/i.test(after)
    )
      continue
    if (
      ingredient.alternatives?.length ||
      /\b(?:optional|to taste|as needed)\b/i.test(ingredient.modifier ?? "")
    )
      continue
    if (quantity?.kind !== "exact" && quantity?.kind !== "range") continue
    if (/^\s+[\d¼-¾⅐-⅞][^,;.]{0,14}\bat a time\b/i.test(after)) continue
    ref.measurement = { start: ref.start, kind: "whole", ingredient }
  }
}

/** Analyze once per recipe revision. References are scoped to ingredient occurrences, not names. */
export function analyzeRecipeInstructions(recipe: RecipeStructure) {
  const sections: { label: string | null; steps: InstructionStep[] }[] =
    findInstructionIngredients(recipe)
  const ingredients = recipe.ingredientSections.flatMap((section) => section.ingredients)
  const uses = new Map<number, Use[]>()
  const uncertainBalances = new Set<number>()
  // An explicit portion with no unique owner also rules out allocating a
  // candidate's entire total, even when that whole mention comes first.
  const ambiguousPortions = new Set<number>()
  for (const { steps } of sections) {
    for (const step of steps) {
      // Allow a narrow set of measured staples even if absent from the list.
      // No fallback for technique, portion size, prepared mixtures or equipment.
      for (const match of step.text.matchAll(
        /\b(?:(?:lemon|lime|orange) juice|flour|sesame oil|(?:shaoxing )?wine|stock|water)\b/gi
      )) {
        if (step.references.some((ref) => ref.start <= match.index && ref.end > match.index))
          continue
        if (hasCompoundSuffix(step.text.slice(match.index + match[0].length))) continue
        if (adjacent(step.text.slice(0, match.index))?.parsed.authoredUnit) {
          step.references.push({
            ingredientIndex: null,
            start: match.index,
            end: match.index + match[0].length,
          })
        }
      }
      step.references.sort((a, b) => a.start - b.start)
      for (const ref of step.references) {
        const prefix = step.text.slice(0, ref.start)
        const fixed = fixedAmount(step.text, ref)
        const primary = writtenAmount(step.text, ref)
        const secondary = parenthetical(step.text, ref)
        const amount = primary ?? secondary
        const name = step.text.slice(ref.start, ref.end)
        if (!fixed && primary && secondary) ref.alternate = explicitMeasurement(name, secondary)
        if (ref.ingredientIndex === null) {
          for (const index of ref.candidates ?? []) {
            uncertainBalances.add(index)
            if (amount) ambiguousPortions.add(index)
          }
          if (!fixed && amount?.parsed.authoredUnit)
            ref.measurement = explicitMeasurement(step.text.slice(ref.start, ref.end), amount)
          continue
        }
        const group = uses.get(ref.ingredientIndex) ?? []
        group.push({
          step,
          ref,
          prefix,
          amount,
          part: prefix.match(relative),
          fixed,
          uncertainBalance: uncertainBalances.has(ref.ingredientIndex),
        })
        uses.set(ref.ingredientIndex, group)
      }
      step.references = step.references.filter(
        (ref) => ref.ingredientIndex !== null || ref.measurement
      )
    }
  }
  for (const [index, group] of uses) {
    const ingredient = ingredients[index]
    // A garnish is not the total for a different component.
    if (
      recipe.ingredientSections.length > 1 &&
      group.length === 1 &&
      !group[0].amount &&
      /\b(?:garnish|finish with|top with)\b/i.test(group[0].prefix) &&
      recipe.ingredientSections.some(
        (section) =>
          section.ingredients.includes(ingredient) &&
          section.label &&
          !/serving|garnish|topping|assembly|finishing/i.test(section.label)
      )
    )
      continue
    allocate(ingredient, group, ambiguousPortions.has(index))
  }
  return sections
}

/** Replace [start, end) with the amount, adding a space before a following word. Render as text, never HTML. */
export function instructionAmounts(
  step: InstructionStep,
  scalingBasis: number,
  selectedYield: number
) {
  return step.references.flatMap(({ ingredientIndex, start, measurement, alternate }) => {
    if (!measurement) return []
    const spans = alternate ? [measurement, alternate] : [measurement]
    try {
      return spans.flatMap((span) => {
        const formatted = formatRecipeQuantity(span.ingredient, scalingBasis, selectedYield)
        if (!formatted.text || !formatted.exact) return []
        // Separate the count from the package size in prose, e.g. "2 (14 oz) cans".
        const size = span.ingredient.packageV1?.size
        const sizeText = size && `${size.lexeme} ${size.authoredUnit}`
        const text = sizeText
          ? formatted.text.replace(` ${sizeText} `, ` (${sizeText}) `)
          : formatted.text
        const end = span.end ?? start
        const connector = size && /\s+of\s+$/i.exec(step.text.slice(span.start, end))
        return [
          {
            ingredientIndex,
            start: span.start,
            end: connector ? span.start + connector.index : end,
            kind: span.kind,
            ...formatted,
            text: text
              .replace(/ (?:count|counts)$/i, "")
              .replace(/ (large|medium|small)s$/i, " $1"),
          },
        ]
      })
    } catch (error) {
      if (error instanceof RecipeQuantityScaleError) return []
      throw error
    }
  })
}
