import type { CanonicalIngredient } from "@/types/database"
import {
  parseIngredientQuantityPrefix,
  parseQuantityV1,
  rationalToNumber,
  formatRecipeQuantity,
} from "./recipe-quantity"

// Read-only interpretation of legacy items such as "juice of 1 lime".
// Keep the original recipe and its shopping/export identity untouched.
function citrusMeasure(ingredient: CanonicalIngredient) {
  if (ingredient.amount != null || ingredient.quantityV1 || ingredient.packageV1 || ingredient.unit)
    return
  const match =
    /^(juice|zest|juice and zest) of ((?:\d+ )?\d+\/\d+|\d+(?:\.\d+)?|[¼½¾]) (lemons?|limes?|oranges?)$/i.exec(
      ingredient.item
    )
  if (!match) return
  const quantityV1 = parseQuantityV1(match[2], "legacy-synthesized")
  if (quantityV1?.kind !== "exact") return
  const fruit = match[3].toLowerCase().replace(/s$/, "")
  const part = match[1].toLowerCase()
  return { fruit, part, ingredient: { ...ingredient, item: fruit + " " + part, quantityV1 } }
}

const fractions: Record<string, string> = {
  "1/2": "½",
  "1/4": "¼",
  "3/4": "¾",
  "1/8": "⅛",
  "3/8": "⅜",
  "5/8": "⅝",
  "7/8": "⅞",
}

function readingQuantityText(text: string) {
  return text
    .replace(/ counts?$/i, "")
    .replace(/ (large|medium|small)s$/i, " $1")
    .replace(/(^|[≈\s–-])(?:(\d+) )?(\d+\/\d+)(?=$|[\s–-])/g, (full, prefix, whole, fraction) =>
      fractions[fraction] ? prefix + (whole ?? "") + fractions[fraction] : full
    )
}

// Recover an authored range only when both the item and its stored unit agree.
// A changed item can retain originalText from a previous edit.
export function readingIngredient(item: CanonicalIngredient) {
  const citrus = citrusMeasure(item)
  if (citrus) return { ingredient: citrus.ingredient, citrus }
  // Preserve the cap instead of treating an optional liquid as a required dose.
  if (
    item.amount == null &&
    !item.quantityV1 &&
    !item.packageV1 &&
    !item.unit &&
    /^up to /i.test(item.item) &&
    /^as needed$/i.test(item.modifier ?? "")
  ) {
    const cap = parseIngredientQuantityPrefix(item.item.slice(6))
    if (
      cap?.confidence === "high" &&
      cap.quantityV1.kind === "exact" &&
      !cap.packageV1 &&
      cap.unit &&
      cap.rest &&
      !cap.quantityV1.qualifier
    ) {
      return {
        upperBound: true,
        ingredient: {
          ...item,
          item: cap.rest,
          quantityV1: cap.quantityV1,
          unit: cap.unit,
          authoredUnit: cap.authoredUnit,
        },
      }
    }
  }
  if (
    !item.quantityV1 &&
    !item.packageV1 &&
    item.originalText &&
    (item.amount == null || /^\d/.test(item.unit ?? ""))
  ) {
    const parsed = parseIngredientQuantityPrefix(item.originalText)
    if (parsed?.confidence === "high" && parsed.quantityV1.kind === "range" && !parsed.packageV1) {
      // Some older imports put the entire range in the unit and its
      // lower bound in amount. Require independent agreement before recovery.
      if (item.amount != null) {
        const stored = parseIngredientQuantityPrefix(item.unit ?? "")
        const range = stored?.quantityV1
        const name = [item.item, ...(item.alternatives ?? [])].join(" or ")
        if (
          stored?.rest ||
          range?.kind !== "range" ||
          stored?.unit !== parsed.unit ||
          name !== parsed.rest ||
          rationalToNumber(range.start) !== Number(item.amount) ||
          rationalToNumber(range.start) !== rationalToNumber(parsed.quantityV1.start) ||
          rationalToNumber(range.end) !== rationalToNumber(parsed.quantityV1.end)
        )
          return { ingredient: item }
        return {
          ingredient: {
            ...item,
            quantityV1: parsed.quantityV1,
            unit: parsed.unit,
            authoredUnit: parsed.authoredUnit,
          },
        }
      }
      const alternate = /^\(([^()]+)\)\s+/.exec(parsed.rest)
      const name = parsed.rest.slice(alternate?.[0].length ?? 0)
      const measure =
        alternate && item.unit && parsed.unit !== item.unit
          ? parseIngredientQuantityPrefix(alternate[1])
          : parsed
      if (
        measure &&
        measure.quantityV1.kind === "range" &&
        (!item.unit || measure.unit === item.unit) &&
        (measure === parsed || !measure.rest) &&
        (name === item.item || name === item.item + ", " + item.modifier)
      ) {
        return {
          ingredient: {
            ...item,
            quantityV1: measure.quantityV1,
            unit: measure.unit,
            authoredUnit: measure.authoredUnit,
          },
        }
      }
    }
  }
  return { ingredient: item }
}

// Round awkward egg counts only if a kitchen fraction is within the same
// tolerance used for other recipe measurements. Preserve the exact rational.
export function readingQuantity(item: CanonicalIngredient, basis: number, selected: number) {
  const result = formatRecipeQuantity(item, basis, selected)
  const text = readingQuantityText(result.text)
  const egg = /^(?:(?:large|medium|small|whole) )?eggs?$/i.test(item.item)
  if (
    !egg ||
    result.exact?.kind !== "exact" ||
    result.exact.qualifier ||
    !/^(?:count|large|medium|small)?$/i.test(item.unit ?? "")
  )
    return { ...result, text }
  const count = rationalToNumber(result.exact.value)
  if (!count || Number.isInteger(count)) return { ...result, text }
  const quarters = Math.round(count * 4)
  const nearest = quarters / 4
  const simplify =
    selected !== basis && nearest !== count && Math.abs(nearest - count) <= count * 0.02
  const whole = Math.floor(nearest)
  const fraction = ["", "¼", "½", "¾"][quarters % 4]
  const size = text.match(/ (?:large|medium|small)$/i)?.[0] ?? ""
  return {
    ...result,
    approximate: simplify || result.approximate,
    text: simplify ? "≈" + (whole || "") + fraction + size : text,
    eggHint: !simplify || fraction ? "Beat one egg and measure the fraction by weight." : undefined,
  }
}

export function eggName(name: string, quantity: ReturnType<typeof readingQuantity>) {
  if (
    quantity.exact?.kind !== "exact" ||
    !/^(?:(?:large|medium|small|whole) )?egg(?: white| yolk)?s?$/i.test(name) ||
    !/^[≈\d\s./¼-¾⅐-⅞]+(?: (?:large|medium|small))?$/i.test(quantity.text)
  )
    return name
  const count = rationalToNumber(quantity.exact.value)
  return count && count > 1
    ? name.replace(/(egg|white|yolk)$/i, "$&s")
    : name.replace(/(egg|white|yolk)s$/i, (word) => word.slice(0, -1))
}
