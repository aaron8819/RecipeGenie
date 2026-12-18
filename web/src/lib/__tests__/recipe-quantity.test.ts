import { describe, expect, it } from "vitest"
import { parseIngredientLine } from "@/lib/recipe-parser"
import {
  divideRationals,
  assertRecipeScalingFeasible,
  formatRecipeQuantity,
  getAuthoredYieldText,
  getSelectedYieldText,
  getScalingBasis,
  isValidQuantityV1,
  multiplyRationals,
  normalizePackageV1,
  normalizeQuantityV1,
  normalizeRationalV1,
  normalizeScaleRatioV1,
  normalizeYieldMetadataV1,
  parseQuantityV1,
  parseRationalLexeme,
  parseYieldMetadata,
  RECIPE_QUANTITY_LIMITS,
  RECIPE_SCALE_ERROR_MESSAGE,
  rationalFromIntegers,
  resolveIngredientQuantity,
  readingAlternatives,
  readingModifier,
  scalePackageV1,
  scaleQuantityV1,
} from "@/lib/recipe-quantity"
import type { Ingredient } from "@/types/database"

function format(
  line: string,
  basis: number,
  selected: number
): string {
  return formatRecipeQuantity(
    parseIngredientLine(line),
    basis,
    selected
  ).text
}

describe("exact recipe quantities", () => {
  it("parses and reduces integers, fractions, mixed values, unicode, and literal decimals", () => {
    expect(parseRationalLexeme("6/8")).toEqual({
      numerator: "3",
      denominator: "4",
    })
    expect(parseRationalLexeme("1 1/2")).toEqual({
      numerator: "3",
      denominator: "2",
    })
    expect(parseRationalLexeme("1½")).toEqual({
      numerator: "3",
      denominator: "2",
    })
    expect(parseRationalLexeme("0.50")).toEqual({
      numerator: "1",
      denominator: "2",
    })
    expect(parseRationalLexeme("0.33")).toEqual({
      numerator: "33",
      denominator: "100",
    })
    expect(parseRationalLexeme("1/0")).toBeNull()
  })

  it("performs exact persisted rational arithmetic", () => {
    expect(
      multiplyRationals(
        rationalFromIntegers(1, 3),
        rationalFromIntegers(3, 4)
      )
    ).toEqual({ numerator: "1", denominator: "4" })
    expect(
      divideRationals(
        rationalFromIntegers(3, 4),
        rationalFromIntegers(3, 2)
      )
    ).toEqual({ numerator: "1", denominator: "2" })
  })

  it("parses ranges, qualifiers, qualitative values, and explicit fallback", () => {
    const range = parseQuantityV1("about 1/2–1½")
    expect(range).toMatchObject({
      kind: "range",
      authored: "about 1/2–1½",
      qualifier: "about",
      startLexeme: "1/2",
      endLexeme: "1½",
      separator: "–",
    })
    expect(parseQuantityV1("to taste")).toMatchObject({
      kind: "qualitative",
    })
    expect(parseQuantityV1("1-ish")).toMatchObject({
      kind: "unparsed",
    })
    expect(isValidQuantityV1(range)).toBe(true)
  })

  it("rejects malformed and impractically large persisted rationals before BigInt conversion", () => {
    const valid = parseQuantityV1("1/2")
    expect(normalizeQuantityV1(valid)).toEqual(valid)
    expect(
      normalizeQuantityV1({
        ...valid,
        authored: 0.5,
      })
    ).toBeNull()
    expect(
      normalizeQuantityV1({
        ...valid,
        value: { numerator: "1000000000000", denominator: "1" },
      })
    ).toBeNull()
    expect(
      normalizeQuantityV1({
        ...valid,
        value: { numerator: "1", denominator: "0000000000001" },
      })
    ).toBeNull()
    expect(
      normalizeQuantityV1({
        ...valid,
        value: { numerator: "-0", denominator: "1" },
      })
    ).toBeNull()
    expect(
      normalizeQuantityV1({
        ...valid,
        value: { numerator: "1", denominator: "0" },
      })
    ).toBeNull()
    expect(normalizeQuantityV1({ ...valid, unexpected: true })).toBeNull()
    expect(normalizeQuantityV1([])).toBeNull()
    expect(normalizeQuantityV1(null)).toBeNull()
    expect(parseRationalLexeme("9".repeat(13))).toBeNull()
    expect(parseRationalLexeme("99999999")).not.toBeNull()
  })

  it("accepts values at trust-boundary limits and rejects the next value", () => {
    expect(
      normalizeRationalV1({
        numerator: RECIPE_QUANTITY_LIMITS.rationalComponent.toString(),
        denominator: RECIPE_QUANTITY_LIMITS.rationalComponent.toString(),
      })
    ).toEqual({ numerator: "1", denominator: "1" })
    expect(
      normalizeRationalV1({
        numerator: (
          RECIPE_QUANTITY_LIMITS.rationalComponent + 1n
        ).toString(),
        denominator: "1",
      })
    ).toBeNull()
    expect(
      normalizeRationalV1({
        numerator: RECIPE_QUANTITY_LIMITS.rationalValue.toString(),
        denominator: "1",
      })
    ).toEqual({
      numerator: RECIPE_QUANTITY_LIMITS.rationalValue.toString(),
      denominator: "1",
    })
    expect(
      normalizeRationalV1({
        numerator: (
          RECIPE_QUANTITY_LIMITS.rationalValue + 1n
        ).toString(),
        denominator: "1",
      })
    ).toBeNull()

    const authoredAtLimit = {
      version: 1,
      kind: "unparsed",
      authored: "x".repeat(
        RECIPE_QUANTITY_LIMITS.authoredQuantityLength
      ),
      source: "authored",
      reason: "x".repeat(RECIPE_QUANTITY_LIMITS.reasonLength),
    }
    expect(normalizeQuantityV1(authoredAtLimit)).toEqual(authoredAtLimit)
    expect(
      normalizeQuantityV1({
        ...authoredAtLimit,
        authored: `${authoredAtLimit.authored}x`,
      })
    ).toBeNull()
    expect(
      normalizeQuantityV1({
        ...authoredAtLimit,
        reason: `${authoredAtLimit.reason}x`,
      })
    ).toBeNull()

    expect(parseYieldMetadata("10000 servings")).not.toBeNull()
    expect(parseYieldMetadata("10001 servings")).toBeNull()
    const yieldAtLimit = {
      ...parseYieldMetadata("1 item"),
      authoredText: `1 ${"x".repeat(
        RECIPE_QUANTITY_LIMITS.authoredYieldLength - 2
      )}`,
      kind: "other",
    }
    expect(normalizeYieldMetadataV1(yieldAtLimit)).toEqual(yieldAtLimit)
    expect(
      normalizeYieldMetadataV1({
        ...yieldAtLimit,
        authoredText: `${yieldAtLimit.authoredText}x`,
      })
    ).toBeNull()
  })

  it("requires authored quantities, lexemes, and rationals to agree exactly", () => {
    const decimal = parseQuantityV1("0.50")
    expect(normalizeQuantityV1(decimal)).toEqual(decimal)
    expect(
      normalizeQuantityV1({
        ...parseQuantityV1("1"),
        authored: "9",
      })
    ).toBeNull()
    expect(
      normalizeQuantityV1({
        ...parseQuantityV1("1"),
        lexeme: "9",
      })
    ).toBeNull()
    expect(
      normalizeQuantityV1({
        ...decimal,
        value: { numerator: "9", denominator: "1" },
      })
    ).toBeNull()

    const range = parseQuantityV1("about 1/2–1½")
    expect(
      normalizeQuantityV1({
        ...range,
        end: { numerator: "9", denominator: "1" },
      })
    ).toBeNull()
    expect(
      normalizeQuantityV1({
        ...range,
        endLexeme: "9",
      })
    ).toBeNull()
    expect(
      normalizeQuantityV1({
        ...range,
        separator: "-",
      })
    ).toBeNull()
    expect(
      normalizeQuantityV1({
        ...range,
        qualifier: "around",
      })
    ).toBeNull()
  })

  it("rejects partial package, yield, and scale metadata", () => {
    expect(normalizePackageV1({})).toBeNull()
    const packageMetadata = {
        version: 1,
        count: parseQuantityV1("1"),
        size: {
          value: { numerator: "14", denominator: "1" },
          lexeme: "14",
          unit: "oz",
          authoredUnit: "oz",
        },
        type: "can",
        authoredType: "can",
      }
    expect(normalizePackageV1(packageMetadata)).not.toBeNull()
    expect(
      normalizePackageV1({
        ...packageMetadata,
        size: { ...packageMetadata.size, lexeme: "999" },
      })
    ).toBeNull()
    expect(
      normalizePackageV1({
        ...packageMetadata,
        size: { ...packageMetadata.size, authoredUnit: "lb" },
      })
    ).toBeNull()
    expect(
      normalizePackageV1({
        ...packageMetadata,
        size: { ...packageMetadata.size, unit: "ounces" },
      })
    ).toBeNull()
    expect(normalizeScaleRatioV1({ numerator: "0", denominator: "1" })).toBeNull()
    expect(
      normalizeScaleRatioV1({ numerator: "101", denominator: "1" })
    ).toBeNull()
    expect(
      normalizeYieldMetadataV1({
        version: 1,
        authoredText: 4,
        kind: "servings",
        scalingBasis: { numerator: "4", denominator: "1" },
      })
    ).toBeNull()
  })
})

describe("recipe quantity formatting", () => {
  it("scales packet counts independently of size and strips the connective", () => {
    const line = "2 (7 g) packets of active dry yeast"
    expect(parseIngredientLine(line).item).toBe("active dry yeast")
    expect(parseIngredientLine("1 packet of yeast").item).toBe("yeast")
    expect(format(line, 4, 2)).toBe("1 (7 g) packet")
    expect(format(line, 4, 6)).toBe("3 (7 g) packets")
  })

  it("fails explicitly at scaling boundaries without returning unscaled values", () => {
    const maximum = parseQuantityV1("100000000")
    const boundary = parseQuantityV1("1000000")
    const overBoundary = parseQuantityV1("1000001")
    expect(maximum).not.toBeNull()
    expect(scaleQuantityV1(maximum!, rationalFromIntegers(1, 1))).toEqual(maximum)
    expect(
      scaleQuantityV1(boundary!, rationalFromIntegers(100, 1))
    ).toMatchObject({
      value: { numerator: "100000000", denominator: "1" },
    })
    expect(() =>
      scaleQuantityV1(overBoundary!, rationalFromIntegers(100, 1))
    ).toThrow(RECIPE_SCALE_ERROR_MESSAGE)
    expect(() =>
      scaleQuantityV1(maximum!, rationalFromIntegers(100, 1))
    ).toThrow(RECIPE_SCALE_ERROR_MESSAGE)

    const range = parseQuantityV1("1000000–1000001")
    expect(() =>
      scaleQuantityV1(range!, rationalFromIntegers(100, 1))
    ).toThrow(RECIPE_SCALE_ERROR_MESSAGE)
  })

  it("fails package count and whole-recipe feasibility atomically", () => {
    const sizedPackage = parseIngredientLine(
      "1000001–1000002 (14 oz) cans tomatoes"
    )
    expect(() =>
      scalePackageV1(
        sizedPackage.packageV1,
        rationalFromIntegers(100, 1)
      )
    ).toThrow(RECIPE_SCALE_ERROR_MESSAGE)
    expect(() =>
      assertRecipeScalingFeasible(
        [
          parseIngredientLine("1 cup flour"),
          sizedPackage,
          parseIngredientLine("2 tbsp oil"),
        ],
        1,
        100
      )
    ).toThrow(RECIPE_SCALE_ERROR_MESSAGE)
  })

  it.each([
    ["1 lb ground beef", "¾ lb"],
    ["1 tsp chili powder", "¾ tsp"],
    ["½ tsp smoked paprika", "⅜ tsp"],
    ["¼ cup water", "3 tbsp"],
    ["6 cups greens", "4½ cups"],
    ["1 cup tomatoes", "¾ cup"],
    ["¼ cup onion", "3 tbsp"],
    ["1 avocado", "¾"],
  ])("scales 4→3: %s", (line, expected) => {
    expect(format(line, 4, 3)).toBe(expected)
  })

  it.each([
    ["¾ cup flour", 4, 6, "1⅛ cups"],
    ["2 tbsp oil", 4, 1, "1½ tsp"],
    ["1–2 tbsp sugar", 4, 3, "¾–1½ tbsp"],
    ["¼–½ cup stock", 4, 3, "3–6 tbsp"],
    ["about 1 cup milk", 4, 3, "about ¾ cup"],
    ["1 L water", 4, 3, "750 mL"],
    ["500 g flour", 4, 6, "750 g"],
    ["250 mL stock", 4, 3, "187.5 mL"],
    ["3¾ cups flour", 4, 5, "4 11/16 cups"],
    ["¼ tsp yeast", 4, 3, "3/16 tsp"],
    ["6 g salt", 4, 5, "7.5 g"],
    ["14 g butter", 4, 5, "17.5 g"],
    ["6 g salt", 4, 3, "4.5 g"],
    ["1 g yeast", 4, 1, "0.25 g"],
    ["3 tbsp tahini", 4, 6, "4½ tbsp"],
    ["2 tbsp tahini", 4, 5, "2½ tbsp"],
    ["1 tbsp oil", 4, 6, "1½ tbsp"],
    ["1 pinch salt", 4, 6, "1½ pinches"],
    ["1/4 tsp baking soda", 9, 10, "≈0.28 tsp"],
    ["2 eggs", 4, 3, "1½"],
    ["1 egg", 6, 5, "5/6"],
    ["1 (14 oz) can tomatoes", 4, 3, "¾ of a 14 oz can"],
    ["about 1 (14 oz) can tomatoes", 4, 3, "about ¾ of a 14 oz can"],
    ["2 (14 oz) cans tomatoes", 4, 6, "3 14 oz cans"],
    ["1–2 (14 oz) cans tomatoes", 4, 6, "1½–3 14 oz cans"],
    ["1–2 (14 oz) cans tomatoes", 4, 1, "¼–½ of a 14 oz can"],
    ["1–3 (14 oz) cans tomatoes", 4, 2, "½–1½ of a 14 oz can"],
    ["2–4 (14 oz) cans tomatoes", 4, 8, "4–8 14 oz cans"],
    ["2–2 (14 oz) cans tomatoes", 4, 2, "1–1 14 oz can"],
  ])("formats %s from %s→%s", (line, basis, selected, expected) => {
    expect(format(line, basis, selected)).toBe(expected)
  })

  it("restores authored lexemes exactly at the scaling basis", () => {
    for (const [line, expected] of [
      ["½ cup milk", "½ cup"],
      ["1/2 cup milk", "1/2 cup"],
      ["1 1/2 cups flour", "1 1/2 cups"],
      ["0.50 cup milk", "0.50 cup"],
      ["1 - 2 tbsp sugar", "1 - 2 tbsp"],
      ["about 1 (14 oz) can tomatoes", "about 1 (14 oz) can"],
      ["1–2 (14 oz) cans tomatoes", "1–2 (14 oz) cans"],
    ]) {
      expect(format(line, 4, 4)).toBe(expected)
    }
  })

  it("is drift-free because every target is calculated from authored values", () => {
    const ingredient = parseIngredientLine("½ tsp paprika")
    expect(formatRecipeQuantity(ingredient, 4, 3).text).toBe("⅜ tsp")
    expect(formatRecipeQuantity(ingredient, 4, 7).text).toBe("⅞ tsp")
    expect(formatRecipeQuantity(ingredient, 4, 3).text).toBe("⅜ tsp")
    expect(formatRecipeQuantity(ingredient, 4, 4).text).toBe("½ tsp")
  })

  it("leaves qualitative and malformed quantities unchanged", () => {
    expect(format("salt, to taste", 4, 3)).toBe("")
    expect(format("1/0 cup mystery", 4, 3)).toBe("1/0")
  })

  it("only flags genuinely impractical tiny measures", () => {
    expect(
      formatRecipeQuantity(parseIngredientLine("1/16 tsp spice"), 4, 3)
        .hardToMeasure
    ).toBe(true)
    expect(
      formatRecipeQuantity(parseIngredientLine("¼ cup water"), 4, 3)
        .hardToMeasure
    ).toBe(false)
  })
})

describe("legacy quantity adapter", () => {
  it("prefers valid structured data", () => {
    const ingredient = parseIngredientLine("½ cup milk")
    ingredient.originalText = "9 cups stale milk"
    expect(resolveIngredientQuantity(ingredient).provenance).toBe("authored")
  })

  it("uses originalText only while it matches current legacy fields", () => {
    const trustworthy: Ingredient = {
      item: "milk",
      amount: 0.5,
      unit: "cup",
      originalText: "½ cup milk",
    }
    expect(resolveIngredientQuantity(trustworthy).provenance).toBe(
      "original-text"
    )

    expect(
      resolveIngredientQuantity({ ...trustworthy, amount: 2 }).provenance
    ).toBe("legacy-synthesized")
    expect(
      resolveIngredientQuantity({ ...trustworthy, item: "cream" }).provenance
    ).toBe("legacy-synthesized")
  })

  it("only hides a modifier that repeats the entire unscaled range", () => {
    const item = { item: "lemon zest", unit: "tsp", amount: 0.5, originalText: "½–1 tsp lemon zest",
      modifier: "0.5 - 1 tsp" }
    expect(readingModifier(item)).toBeUndefined()
    expect(formatRecipeQuantity(item, 4, 5).text).toBe("⅝–1¼ tsp")
    expect(item.modifier).toBe("0.5 - 1 tsp")
    for (const modifier of ["0.5 - 1 tbsp", "1–2 tsp", "½–1 tsp grated", "13–14 oz", "cut into 2–3 pieces"]) {
      expect(readingModifier({ ...item, modifier })).toBe(modifier)
    }
    expect(readingModifier({ ...item, originalText: undefined })).toBe(item.modifier)
  })

  it("scales a repeating legacy fraction without silently adopting a conflicting original", () => {
    const row = { item: "grated Parmesan", unit: "cup", amount: 1 / 3, originalText: "¼ cup grated Parmesan" }
    const result = formatRecipeQuantity(row, 4, 5)
    expect(result.sourceConflict).toBe("¼ cup")
    expect(result.text).toContain("cup")
    expect(result.exact).toMatchObject({ kind: "exact", value: { numerator: "5", denominator: "12" } })
    expect(formatRecipeQuantity(row, 4, 8).exact).toMatchObject({ value: { numerator: "2", denominator: "3" } })
    expect(formatRecipeQuantity({ ...row, amount: 0.25 }, 4, 5).sourceConflict).toBeUndefined()
    expect(formatRecipeQuantity({ ...row, item: "milk" }, 4, 5).sourceConflict).toBeUndefined()
    expect(resolveIngredientQuantity({ ...row, amount: 0.333333333333 }).quantity?.kind).toBe("unparsed")
  })

  it.each([
    { item: "cornstarch", unit: "tbsp", amount: 3, originalText: "3–4 tbsp cornstarch" },
    { item: "water", unit: "1-2 tbsp", amount: 1, originalText: "1–2 tbsp water" },
    { item: "broccoli", unit: "1-2 cups", amount: 1, alternatives: ["snap peas"], originalText: "1–2 cups broccoli or snap peas" },
    { item: "fish sauce", unit: "tsp", amount: 1.5, originalText: "1–2 tsp fish sauce (plus more to taste)" },
    { item: "garlic", unit: "clove", amount: 2, modifier: "minced", originalText: "1–2 cloves garlic, minced" },
  ])("recovers source-confirmed $item ranges at both yields", row => {
    const base = formatRecipeQuantity(row, 4, 4)
    const doubled = formatRecipeQuantity(row, 4, 8)
    expect(base.exact?.kind).toBe("range")
    expect(doubled.exact).toMatchObject({
      kind: "range",
      start: { numerator: row.amount === 3 ? "6" : "2" },
      end: { numerator: row.amount === 3 ? "8" : "4" },
    })
    expect(doubled.text).not.toContain("1-2")
  })

  it("rejects stale, conflicting or structured range evidence", () => {
    const row = { item: "water", unit: "tbsp", amount: 1, originalText: "1–2 tbsp water" }
    for (const override of [
      { amount: 9 }, { item: "oil" }, { unit: "cup" }, { unit: "1-3 tbsp" },
      { originalText: "1–2 tbsp water chestnuts" }, { quantityV1: parseQuantityV1("1") },
    ]) {
      expect(resolveIngredientQuantity({ ...row, ...override }).quantity?.kind).toBe("exact")
    }
  })

  it("keeps the saved choice while correctly parsing new parenthetical sugar choices", () => {
    const originalText = "1–2 tsp sugar (palm or brown)"
    const row = { item: "brown sugar", unit: "tsp", amount: 1.5, originalText, alternatives: ["brown)"] }
    expect(readingAlternatives(row)).toEqual(["palm sugar"])
    expect(row.alternatives).toEqual(["brown)"])
    expect(formatRecipeQuantity(row, 4, 8).exact?.kind).toBe("range")
    expect(parseIngredientLine(originalText)).toMatchObject({ item: "palm sugar", alternatives: ["brown sugar"] })
    expect(parseIngredientLine("2 cups berries (fresh or frozen)").alternatives).toBeUndefined()
    expect(parseIngredientLine("1 cup stock or water (hot or cold)")).toMatchObject({
      item: "stock", alternatives: ["water (hot or cold)"],
    })
  })

  it("fails safely for missing and malformed legacy values", () => {
    expect(
      resolveIngredientQuantity({ item: "salt", amount: null, unit: "" })
    ).toMatchObject({ quantity: null, provenance: "missing" })
    expect(
      resolveIngredientQuantity({
        item: "mystery",
        amount: "1/0",
        unit: "cup",
      })
    ).toMatchObject({
      provenance: "legacy-synthesized",
      quantity: { kind: "unparsed" },
    })
  })
})

describe("yield metadata", () => {
  it("preserves serving ranges and uses the lower endpoint as basis", () => {
    const metadata = parseYieldMetadata("4–5 servings")
    expect(metadata).toMatchObject({
      authoredText: "4–5 servings",
      kind: "servings",
      scalingBasis: { numerator: "4", denominator: "1" },
      range: {
        startLexeme: "4",
        endLexeme: "5",
        separator: "–",
      },
    })
    expect(getScalingBasis(metadata, 9)).toBe(4)
    expect(getAuthoredYieldText(metadata, 9)).toBe("4–5 servings")
  })

  it("keeps item yields distinct from servings", () => {
    const metadata = parseYieldMetadata("12 cookies")
    expect(metadata).toMatchObject({
      authoredText: "12 cookies",
      kind: "items",
      scalingBasis: { numerator: "12", denominator: "1" },
    })
  })

  it("preserves qualified non-serving yields", () => {
    const metadata = parseYieldMetadata("about 1 loaf")
    expect(metadata).toMatchObject({
      authoredText: "about 1 loaf",
      kind: "other",
      value: { numerator: "1", denominator: "1" },
      scalingBasis: { numerator: "1", denominator: "1" },
    })
    expect(getSelectedYieldText(metadata, 1, 1)).toBe("about 1 loaf")
    expect(getSelectedYieldText(metadata, 1, 2)).toBe("2 loaves")
    expect(
      getSelectedYieldText(parseYieldMetadata("12 cookies"), 12, 6)
    ).toBe("6 cookies")
  })

  it("keeps an explicitly edited basis", () => {
    expect(parseYieldMetadata("4–5 servings", 5)?.scalingBasis).toEqual({
      numerator: "5",
      denominator: "1",
    })
  })

  it("rejects authored yield metadata that contradicts its exact values", () => {
    const exact = parseYieldMetadata("12 cookies")
    const range = parseYieldMetadata("4–5 servings")
    expect(
      normalizeYieldMetadataV1({
        ...exact,
        authoredText: "9 cookies",
      })
    ).toBeNull()
    expect(
      normalizeYieldMetadataV1({
        ...range,
        range: {
          ...range?.range,
          end: { numerator: "9", denominator: "1" },
        },
      })
    ).toBeNull()
    expect(
      normalizeYieldMetadataV1({
        ...range,
        kind: "items",
      })
    ).toBeNull()
  })
})
