import { describe, it, expect } from "vitest"
import { eggName, readingIngredient, readingQuantity } from "../recipe-reading-quantity"
import { analyzeRecipeInstructions, instructionAmounts } from "../recipe-instruction-quantities"

describe("read-only ingredient recovery", () => {
  it.each([
    [{ item: "water", amount: 1, unit: "1-2 tbsp", originalText: "1–2 tbsp water" }, "2–4 tbsp"],
    [{ item: "salt", amount: 0.75, unit: "0.75-1 tsp", originalText: "¾–1 tsp salt" }, "1½–2 tsp"],
    [{ item: "greens", amount: null, unit: "", originalText: "2–3 cups greens" }, "4–6 cups"],
    [
      { item: "flour", amount: null, unit: "g", originalText: "3¾–4 cups (470–500g) flour" },
      "940–1000 g",
    ],
  ] as const)("recovers %o without mutating the saved item", (item, expected) => {
    const before = { ...item }
    const { ingredient } = readingIngredient(item)
    expect(readingQuantity(ingredient, 4, 8).text).toBe(expected)
    expect(item).toEqual(before)
  })
  it.each([
    { item: "onion", amount: null, unit: "", originalText: "2–3 cups greens" },
    { item: "oil", amount: 2, unit: "1-2 tbsp", originalText: "1–2 tbsp oil" },
    { item: "oil", amount: 1, unit: "1-3 tbsp", originalText: "1–2 tbsp oil" },
    { item: "oil", amount: 1, unit: "1-2 tsp", originalText: "1–2 tbsp oil" },
    { item: "salt", amount: null, unit: "g", originalText: "1–2 tsp salt" },
    { item: "Juice of 1 lime", amount: 2, unit: "tbsp" },
  ])("rejects stale or contradictory data %o", (item) => {
    expect(readingIngredient(item).ingredient).toBe(item)
  })

  it("uses the citrus count in the rice step, not the earlier pickle", () => {
    const steps = analyzeRecipeInstructions({
      ingredientSections: [
        {
          label: "Herb rice",
          ingredients: [
            { item: "rice", amount: 1, unit: "cup" },
            { item: "Juice of 1 lime", amount: null, unit: "" },
          ],
        },
      ],
      instructionSections: [
        { label: null, steps: ["Toss onions with lime juice.", "Mix rice with lime juice."] },
      ],
    })[0].steps
    expect(instructionAmounts(steps[0], 4, 6)).toEqual([])
    expect(instructionAmounts(steps[1], 4, 6).map((a) => a.text)).toEqual([
      "1½ cups",
      "juice of 1½ limes",
    ])
  })
  it("preserves the fruit when splitting a citrus quantity", () => {
    const steps = analyzeRecipeInstructions({
      ingredientSections: [
        { label: null, ingredients: [{ item: "Juice of 1 lime", unit: "", amount: null }] },
      ],
      instructionSections: [
        { label: null, steps: ["Add half the lime juice.", "Add remaining lime juice."] },
      ],
    })[0].steps
    expect(steps.flatMap((step) => instructionAmounts(step, 4, 8).map((a) => a.text))).toEqual([
      "juice of 1 lime",
      "juice of 1 lime",
    ])
  })

  it("labels citrus totals after a conditional splash", () => {
    const steps = analyzeRecipeInstructions({
      ingredientSections: [
        { label: null, ingredients: [{ item: "Juice of 1 lime", unit: "", amount: null }] },
      ],
      instructionSections: [
        { label: null, steps: ["Add a splash of lime juice if dry.", "Add lime juice."] },
      ],
    })[0].steps
    const [amount] = instructionAmounts(steps[1], 4, 8)
    expect(amount.text).toBe(" (juice of 2 limes total)")
    expect(amount.start).toBe(amount.end)
  })

  it("keeps an optional cap as a limit, never a required amount", () => {
    const item = {
      item: "Up to 1/2 cup vegetable broth",
      amount: null,
      unit: "",
      modifier: "as needed",
    }
    const reading = readingIngredient(item)
    expect(reading.upperBound).toBe(true)
    expect(reading.ingredient.item).toBe("vegetable broth")
    expect(readingQuantity(reading.ingredient, 4, 8).text).toBe("1 cup")
    const steps = analyzeRecipeInstructions({
      ingredientSections: [{ label: null, ingredients: [item] }],
      instructionSections: [
        { label: null, steps: ["Add half the broth.", "Add the remaining broth."] },
      ],
    })[0].steps
    expect(steps.flatMap((step) => instructionAmounts(step, 4, 8))).toEqual([])
  })
  it("preserves the size descriptor and pluralizes the food", () => {
    const q = readingQuantity({ item: "egg", amount: 1, unit: "large" }, 8, 9)
    expect([q.text, eggName("egg", q)]).toEqual(["1⅛ large", "eggs"])
    expect(eggName("egg whites", q)).toBe("egg whites")
  })
  it("never rounds a tiny quantity to zero", () => {
    const ingredient = { item: "salt", amount: 0.1, unit: "g" }
    expect(readingQuantity(ingredient, 10, 1).text).toBe("0.01 g")
    expect(readingQuantity(ingredient, 100, 1).text).toBe("0.001 g")
  })
})
