import { describe, expect, it } from "vitest"
import { parseIngredientLine } from "../recipe-parser"
import {
  resolveRecipeShoppingIngredients,
  resolveShoppingIngredient,
} from "../shopping-ingredient-resolution"

describe("resolveShoppingIngredient", () => {
  it("preserves normalized identity, display, scale, alternatives, and family evidence", () => {
    const ingredient = {
      item: "Kosher Salt",
      amount: 2,
      unit: "teaspoons",
      alternatives: ["Sea Salt"],
    }
    const original = structuredClone(ingredient)
    const result = resolveShoppingIngredient({
      ingredient,
      scale: 2,
      exactScaleV1: { numerator: "2", denominator: "1" },
      recipeId: "recipe-a",
      sourceOrdinal: 7,
    })

    expect(result).toMatchObject({
      purchaseKey: 'kosher salt',
      displayName: "kosher salt (or sea salt)",
      quantity: { amount: 4, unit: "tsp" },
      purchaseUnit: "tsp",
      pantryMatchKeys: ["kosher salt", "sea salt"],
      sourceOrdinal: 7,
    })
    expect(result.exclusionFamily).toBeUndefined()
    expect(ingredient).toEqual(original)
  })

  it("uses the recovered alternative without changing the primary purchase", () => {
    const result = resolveShoppingIngredient({
      ingredient: {
        item: "brown sugar", amount: 1.5, unit: "tsp", alternatives: ["brown)"],
        originalText: "1–2 tsp sugar (palm or brown)",
      },
      recipeId: "recipe-a",
    })
    expect(result.purchaseKey).toBe("brown sugar")
    expect(result.displayName).toBe("brown sugar (or palm sugar)")
    expect(result.pantryMatchKeys).toEqual(["brown sugar", "palm sugar"])
  })

  it("separates a recovered range from the legacy purchase unit", () => {
    const result = resolveShoppingIngredient({
      ingredient: { item: "water", amount: 1, unit: "1-2 tbsp", originalText: "1–2 tbsp water" },
      recipeId: "recipe-a",
      scale: 2,
    })
    expect(result.purchaseKey).toBe("water")
    expect(result.quantity).toMatchObject({
      unit: "tbsp",
      exactQuantityV1: { kind: "range", start: { numerator: "2" }, end: { numerator: "4" } },
    })
  })

  it("retains exact range/package metadata and separates their aggregate identities", () => {
    const range = parseIngredientLine("1-2 cups milk")
    const packaged = parseIngredientLine("2 (14 oz) cans tomatoes")
    const resolvedRange = resolveShoppingIngredient({
      ingredient: range,
      recipeId: "recipe-a",
      exactScaleV1: { numerator: "1", denominator: "1" },
    })
    const resolvedPackage = resolveShoppingIngredient({
      ingredient: packaged,
      recipeId: "recipe-a",
      exactScaleV1: { numerator: "1", denominator: "1" },
    })

    expect(resolvedRange.quantity?.exactQuantityV1?.kind).toBe("range")
    expect(resolvedPackage.quantity?.exactPackageV1).toBeDefined()
    expect(resolvedRange.aggregateKey).not.toBe(resolvedPackage.aggregateKey)
  })

  it("uses source order but never array position in identity", () => {
    const sections = [
      { label: "First", ingredients: [{ item: "garlic", amount: 1, unit: "clove" }] },
      { label: "Second", ingredients: [{ item: "milk", amount: null, unit: "" }] },
    ]
    const results = resolveRecipeShoppingIngredients(sections, { recipeId: "recipe-a" })
    const moved = resolveShoppingIngredient({
      ingredient: sections[0].ingredients[0],
      recipeId: "recipe-a",
      sourceOrdinal: 99,
    })

    expect(results.map((result) => result.displayName)).toEqual(["garlic", "milk"])
    expect(results[0].aggregateKey).toBe(moved.aggregateKey)
    expect(results[1].quantity).toMatchObject({
      amount: null, exactQuantityV1: { kind: 'qualitative', authored: 'As needed' },
    })
  })

  it("uses semantic range identity rather than authored punctuation", () => {
    const hyphen = resolveShoppingIngredient({
      ingredient: parseIngredientLine("1-2 cups milk"),
      recipeId: "recipe-a",
    })
    const enDash = resolveShoppingIngredient({
      ingredient: parseIngredientLine("1–2 cups milk"),
      recipeId: "recipe-a",
    })
    const differentRange = resolveShoppingIngredient({
      ingredient: parseIngredientLine("2-3 cups milk"),
      recipeId: "recipe-a",
    })
    expect(hyphen.aggregateKey).toBe(enDash.aggregateKey)
    expect(hyphen.aggregateKey).not.toBe(differentRange.aggregateKey)
  })

  it("keeps conservative ingredient distinctions while merging true equivalents", () => {
    const first = resolveShoppingIngredient({
      ingredient: { item: "apples", amount: 1, unit: "count" },
    })
    const equivalent = resolveShoppingIngredient({
      ingredient: { item: "apple", amount: 2, unit: "count" },
    })
    const distinct = resolveShoppingIngredient({
      ingredient: { item: "granny smith apple", amount: 1, unit: "count" },
    })

    expect(first.purchaseKey).toBe(equivalent.purchaseKey)
    expect(first.aggregateKey).toBe(equivalent.aggregateKey)
    expect(first.aggregateKey).not.toBe(distinct.aggregateKey)
  })

  it("retains the narrow citrus overlap intent needed by the projector", () => {
    const resolved = resolveShoppingIngredient({
      ingredient: { item: "lemon, zested", amount: 1, unit: "count" },
      recipeId: "recipe-a",
    })
    expect(resolved).toMatchObject({
      purchaseKey: 'lemon',
      purchaseUnit: "count",
      citrusPrep: "zested",
    })
  })
})
