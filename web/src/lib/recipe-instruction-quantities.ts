import type { CanonicalIngredient, RationalV1, RecipeStructure } from "@/types/database"
import { readingIngredient, readingQuantity } from "./recipe-reading-quantity"
import { getIngredientDisplayUnit } from "./ingredient-units"
import {
  findInstructionIngredients,
  hasCompoundSuffix,
  type IngredientReference,
} from "./recipe-instruction-ingredients"
import {
  multiplyRationals,
  parseIngredientQuantityPrefix,
  type ParsedIngredientQuantityPrefix,
  parseQuantityV1,
  parseRationalLexeme,
  RecipeQuantityScaleError,
  readingAlternatives,
  remainingRecipeAmount,
  resolveIngredientQuantity,
} from "./recipe-quantity"

type Measurement = {
  kind: "explicit" | "whole" | "fraction" | "remaining"
  start: number
  end?: number
  ingredient: CanonicalIngredient
  countUnit?: string
  totalOnly?: boolean
  citrus?: { fruit: string; part: string }
}

export type InstructionStep = {
  text: string
  references: (IngredientReference & {
    measurement?: Measurement
    alternate?: Measurement
  })[]
}

const relative =
  /(?<!\S)(half|(?:a|one) third|(?:a|one) quarter|[¼½¾⅓⅔]|[1-9]\/\d+|remaining|rest of|remainder of)(?: of)?(?: the)?\s+$/i
const uncertain =
  /\b(?:some|more|extra|another|additional|reserved|prepared|remaining|divided|a|an|one|two|three|few|little|pinch|dash|splash|drizzle|handful|portion|part|thirds?|quarters?|rest|half|to taste|as needed|of|with some)(?: of)?(?: the)?\s+$/i
// Restrict inferred totals to a noun slot, not the tail of an unrelated
// compound ("almond milk", "garlic salt") or an unknown unit ("a knob of").
const nounSlot =
  /(?:(?:^|:\s+)[\p{L}-]+|[,;:(]|\b(?:mixing|cube|mash|add|adding|mix|stir|whisk|pour|fold|blend|beat|combine|cook|fry|sauté|saut\u00C3\u00A9|simmer|bring|place|layer|spread|scatter|sprinkle|drizzle|toss|use|heat|melt|slice|squeeze|chop|serve|top|garnish|and|with|in|into|on|over|to|from|through|plus|together|between|under|around|then|the))\s+$/iu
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
    const contents = paren[1].replace(/^start with\s+/i, "")
    const parsed = parseIngredientQuantityPrefix(contents)
    if (parsed?.authoredUnit && !parsed.rest && parsed.confidence === "high") {
      const start = ref.end + paren[0].indexOf(contents)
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

// Keep the full phrase boundary so qualifiers after either choice still apply.
function choiceEnd(
  ingredient: CanonicalIngredient,
  step: InstructionStep,
  ref: IngredientReference,
  ingredients: CanonicalIngredient[]
) {
  const choices = readingAlternatives(ingredient)
  if (choices?.length !== 1) return
  const mention = step.text.slice(ref.start, ref.end)
  if (/^sugar$/i.test(mention) && [ingredient.item, choices[0]].every(
    name => /^(?:palm|white|brown|granulated|coconut) sugar$/i.test(name)
  )) {
    const competingSugar = ingredients.some((other, index) =>
      index !== ref.ingredientIndex && [other.item, ...(other.alternatives ?? [])].some(
        name => /\bsugar\b/i.test(name)
      )
    )
    return competingSugar ? undefined : ref.end
  }

  const phrase = step.text.slice(ref.start).split(/[,.;:!?]/, 1)[0]
  if (phrase.toLowerCase().replace(/\s*\/\s*/g, "/") !==
      (ingredient.item + "/" + choices[0]).toLowerCase()) return
  const end = ref.start + phrase.length
  if (step.references.some(other => other.start > ref.start && other.start < end)) return
  return end
}

function allocate(ingredients: CanonicalIngredient[], index: number, uses: Use[], ambiguousPortion: boolean) {
  const ingredient = ingredients[index]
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
  // Cooking noodles or mixing a filling uses the whole supply before
  // the prepared component is distributed across layers.
  const preparedForLayers =
    uses.length > 1 &&
    ((/\b(?:cook|boil)\s+(?:the\s+)?$/i.test(uses[0].prefix) &&
      /\bnoodles?\b/i.test(ingredient.item)) ||
      (/^mix\b.*$/i.test(uses[0].prefix) && /\bricotta\b/i.test(ingredient.item))) &&
    uses
      .slice(1)
      .every(
        (use) =>
          /^(?:layer|top)\b/i.test(use.step.text) &&
          (!use.amount || (use.part && !use.amount.parsed.authoredUnit))
      )
  // A measured starting range can precede optional adjustments in the same step.
  const adjustable = quantity?.kind === "range" &&
    /^adjust to taste$/i.test(ingredient.modifier ?? "") &&
    uses.slice(1).every(use => use.step === uses[0].step &&
      /\btaste and adjust\b[^.;]*\bmore\s+$/i.test(use.prefix))
  const divided =
    (repeated && !preparedForLayers) ||
    /\bdivided\b/i.test(
      [ingredient.item, ingredient.modifier, ingredient.originalText].join(" ")
    ) ||
    uses.some(
      (use, index) =>
        (!preparedForLayers && (use.amount || use.part)) ||
        (/\b(?:more|some|another|extra|reserved)\s+$/i.test(use.prefix) &&
          !(adjustable && index > 0))
    )

  for (const [i, { ref, prefix, amount, part, step, uncertainBalance, fixed }] of uses.entries()) {
    if (preparedForLayers && i > 0) continue
    if (fixed) {
      balance = null
      continue
    }
    if (uncertainBalance) balance = null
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
    if (
      i === 1 &&
      !divided &&
      !ambiguousPortion &&
      total &&
      /\b(?:splash|drizzle) of\s+$/i.test(uses[0].prefix) &&
      /\bif\b/i.test(uses[0].step.text.slice(uses[0].ref.end)) &&
      /\b(?:stir in|pour in|add)\s+$/i.test(prefix)
    ) {
      ref.measurement = { start: ref.end, end: ref.end, kind: "whole", ingredient, totalOnly: true }
      continue
    }
    if (i || divided || ambiguousPortion || !nounSlot.test(context) || uncertain.test(context))
      continue
    const end = ingredient.alternatives?.length ? choiceEnd(ingredient, step, ref, ingredients) : ref.end
    if (end === undefined) continue
    const suffix = step.text.slice(end)
    if (
      /[\d¼-¾⅐-⅞]\S*(?:\s+\w+){0,2}\s*$/.test(prefix) ||
      /^,?\s+(?:to taste|as needed|as desired)\b/i.test(suffix) ||
      (/\b(?:salt|pepper)$/i.test(step.text.slice(ref.start, ref.end)) &&
        /^\s+and\s+(?:black )?(?:salt|pepper),?\s+(?:to taste|as needed|as desired)\b/i.test(suffix))
    )
      continue
    if (!adjustable && /\b(?:optional|to taste|as needed)\b/i.test(ingredient.modifier ?? "")) continue
    if (quantity?.kind !== "exact" && quantity?.kind !== "range") continue
    if (/^\s+[\d¼-¾⅐-⅞][^,;.]{0,14}\bat a time\b/i.test(suffix)) continue
    const mentioned = step.text.slice(ref.start, ref.end)
    const countUnit =
      /^sheets? lasagna /i.test(ingredient.item) && !/sheets?/i.test(mentioned)
        ? "sheet"
        : /^packet /i.test(ingredient.item) && !/packet/i.test(mentioned)
        ? "packet"
        : /garlic cloves?$/i.test(ingredient.item) && /^garlic$/i.test(mentioned)
        ? "clove"
        : undefined
    ref.measurement = { start: ref.start, kind: "whole", ingredient, countUnit }
  }
}

/** Analyze once per recipe revision. References are scoped to ingredient occurrences, not names. */
export function analyzeRecipeInstructions(recipe: RecipeStructure) {
  const citrus: ReturnType<typeof readingIngredient>["citrus"][] = []
  const ingredientSections = recipe.ingredientSections.map((section) => ({
    ...section,
    ingredients: section.ingredients.map((item) => {
      const reading = readingIngredient(item)
      citrus.push(reading.citrus)
      // A cap is useful in the ingredient panel, but cannot fund a portion or remainder.
      return reading.upperBound
        ? { ...reading.ingredient, quantityV1: undefined, originalText: undefined }
        : reading.ingredient
    }),
  }))
  const sections: { label: string | null; steps: InstructionStep[] }[] = findInstructionIngredients(
    { ...recipe, ingredientSections }
  )
  const ingredients = ingredientSections.flatMap((section) => section.ingredients)
  const uses = new Map<number, Use[]>()
  const uncertainBalances = new Set<number>()
  // An explicit portion with no unique owner also rules out allocating a
  // candidate's entire total, even when that whole mention comes first.
  const ambiguousPortions = new Set<number>()
  for (const { steps } of sections) {
    for (const step of steps) {
      // Allow a narrow set of measured staples even if absent from the list.
      // Prepared sauces need evidence of a recipe portion, not just a technique.
      for (const match of step.text.matchAll(
        /\b(?:(?:lemon|lime|orange) juice|flour|sesame oil|(?:shaoxing )?wine|stock|water|egg whites?|egg yolks?|shredded cheese|sauce|marinade)\b/gi
      )) {
        if (step.references.some((ref) => ref.start <= match.index && ref.end > match.index))
          continue
        if (hasCompoundSuffix(step.text.slice(match.index + match[0].length))) continue
        const before = step.text.slice(0, match.index)
        const written = adjacent(before)
        if (!written) continue
        if (/^(?:sauce|marinade)$/i.test(match[0])) {
          const after = step.text.slice(match.index + match[0].length)
          if (
            !/^\s+(?:for (?:topping|finishing)|before adding)\b/i.test(after) &&
            !/\b(?:mix|combine|stir|shred)\b[^.!?;]*$/i.test(before)
          )
            continue
        }
        if (written.parsed.authoredUnit || /^egg (?:white|yolk)s?$/i.test(match[0])) {
          step.references.push({
            ingredientIndex: null,
            // A measured blend leaves no reliable balance for any one variety.
            candidates: /^shredded cheese$/i.test(match[0])
              ? ingredients.flatMap(({ item }, index) =>
                  /\bcheese$/i.test(item) && !/\bcream cheese$/i.test(item) ? [index] : []
                )
              : undefined,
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
          if (
            !fixed &&
            amount &&
            (amount.parsed.authoredUnit || /^egg (?:white|yolk)s?$/i.test(name))
          ) {
            ref.measurement = explicitMeasurement(name, amount)
          }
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
      ingredientSections.some(
        (section) =>
          section.ingredients.includes(ingredient) &&
          section.label &&
          !/serving|garnish|topping|assembly|finishing/i.test(section.label)
      )
    )
      continue
    const source = citrus[index]
    // A citrus count in a named rice component doesn't belong to a prior pickle.
    const section = source && ingredientSections.find((s) => s.ingredients.includes(ingredient))
    const scoped =
      section && /\brice$/i.test(section.label ?? "") && group.length > 1
        ? group.filter((use) => /\brice\b/i.test(use.step.text) || use.amount)
        : group
    allocate(ingredients, index, scoped, ambiguousPortions.has(index))
    if (source) {
      for (const { ref } of group) {
        if (ref.measurement && ref.measurement.kind !== "explicit") {
          ref.measurement.citrus = source
          ref.measurement.end = ref.end
        }
      }
    }
  }
  // Ambiguous mentions can still rule out a shared choice during allocation.
  for (const { steps } of sections) {
    for (const step of steps) {
      step.references = step.references.filter(ref => ref.ingredientIndex !== null || ref.measurement)
    }
  }
  return sections
}

/** Replace [start, end) with the amount, adding a space before a following word. Render as text, never HTML. */
export function instructionAmounts(
  step: InstructionStep,
  scalingBasis: number,
  selectedYield: number
) {
  const amounts = step.references.flatMap(({ ingredientIndex, start, measurement, alternate }) => {
    if (!measurement) return []
    const spans = alternate ? [measurement, alternate] : [measurement]
    try {
      return spans.flatMap((span) => {
        const formatted = readingQuantity(span.ingredient, scalingBasis, selectedYield)
        if (!formatted.text || !formatted.exact) return []
        // Separate the count from the package size in prose, e.g. "2 (14 oz) cans".
        const size = span.ingredient.packageV1?.size
        const sizeText = size && `${size.lexeme} ${size.authoredUnit}`
        const display =
          span.countUnit && (!span.ingredient.unit || span.ingredient.unit === "count")
            ? formatted.text + " " + span.countUnit + (formatted.text === "1" ? "" : "s")
            : formatted.text
        const text = sizeText ? formatted.text.replace(` ${sizeText} `, ` (${sizeText}) `) : display
        const phrase = span.citrus
          ? `${span.citrus.part} of ${text} ${span.citrus.fruit}${text === "1" ? "" : "s"}`
          : text
        const end = span.end ?? start
        const connector = size && /\s+of\s+$/i.exec(step.text.slice(span.start, end))
        return [
          {
            ingredientIndex,
            start: span.start,
            end: connector ? span.start + connector.index : end,
            kind: span.kind,
            ...formatted,
            portionText: span.totalOnly ? null : span.countUnit ? formatted.text : text,
            text: span.totalOnly ? ` (${phrase} total)` : phrase,
          },
        ]
      })
    } catch (error) {
      if (error instanceof RecipeQuantityScaleError) return []
      throw error
    }
  })

  // Keep whole pieces inside the scaled range. A single fixed split needs an integral count per serving.
  for (const match of step.text.matchAll(
    /\b(?:form|shape|roll|divide)(?: (?:it|the (?:mixture|dough)))?(?: into)? (?:approximately |about )?((\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?) ((?:equal |oval |kofta )*)(patties|meatballs|rolls|portions|balls|pieces)(?:\/logs)?(?=[.,;!]|$| about [\d¼-¾⅐-⅞])/gi
  )) {
    const count = Number(match[2])
    const upper = Number(match[3] ?? match[2])
    if (
      !count ||
      !Number.isSafeInteger(scalingBasis) ||
      scalingBasis <= 0 ||
      !Number.isSafeInteger(selectedYield) ||
      selectedYield <= 0 ||
      // A fixed dough split (e.g. two pizza balls for four servings) is ambiguous.
      (!match[3] && count % scalingBasis !== 0) ||
      upper < count ||
      /^[.,;!]\s*(?:repeat\b|(?:for\s+)?(?:per|each|every)\b|at a time\b)/i.test(
        step.text.slice(match.index + match[0].length)
      ) ||
      /\b(?:each|per|batch)\b/i.test(step.text.slice(0, match.index).split(/[.!?]/).at(-1) ?? "")
    )
      continue
    const start = match.index + match[0].indexOf(match[1])
    const end = start + match[1].length
    if (amounts.some((a) => a.start < end && a.end > start)) continue
    const min = Math.ceil((count * selectedYield) / scalingBasis)
    const max = Math.floor((upper * selectedYield) / scalingBasis)
    if (min > max) continue
    const scaled = min === max ? String(min) : min + (match[1].includes("–") ? "–" : "-") + max
    const singular =
      scaled === "1"
        ? match[4] +
          match[5].toLowerCase().replace(/ies$/, "y").replace(/s$/, "") +
          (match[0].endsWith("/logs") ? "/log" : "")
        : null
    amounts.push({
      start,
      end: singular ? match.index + match[0].length : end,
      ingredientIndex: null,
      kind: "explicit",
      text: singular ? "1 " + singular : scaled,
      portionText: scaled,
      approximate: false,
      hardToMeasure: false,
      exact: parseQuantityV1(scaled, "legacy-synthesized"),
    })
  }
  return amounts.sort((a, b) => a.start - b.start)
}
