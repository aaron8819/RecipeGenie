import { describe, expect, it } from "vitest"
import { canonicalizeRecipeFixture } from "@/test/recipe-fixtures"
import { auditRequest, cookingPreferences, readAudit } from "../recipe-audit"
import { parseQuantityV1 } from "../recipe-quantity"
import { shoppingContribution } from "../shopping-sources"

const recipe = canonicalizeRecipeFixture({
  id: "chili", name: "Turkey chili", servings: 4, user_id: "private-owner",
  notes: ["private note"], favorite: true, updated_at: "2026-01-01T00:00:00Z",
  fixtureIngredients: [
    { item: "turkey", amount: 1, unit: "lb" },
    { item: "stock", amount: "1/3", unit: "cup", quantityV1: parseQuantityV1("1/3")!, alternatives: ["water"] },
  ],
  fixtureInstructions: ["Brown turkey.", "Add stock."],
})
const response = {
  version: 1, recipeId: recipe.id, baseRevision: recipe.updated_at, rationale: "Brown longer for flavor.",
  revision: {
    ingredientSections: recipe.ingredientSections,
    instructionSections: [{ label: null, steps: ["Brown deeply.", "Add stock."] }],
  },
}

describe("portable recipe audit", () => {
  it("includes exact saved inputs and scoped decisions without private fields", () => {
    const request = auditRequest(recipe, "Simplify", cookingPreferences, "No kidney beans")
    expect(request).toContain("No kidney beans")
    expect(request).toContain(JSON.stringify(recipe.ingredientSections))
    expect(request).not.toMatch(/private-owner|private note/)
    expect(cookingPreferences).not.toContain("beans")
  })

  it("returns only an editable proposal or findings", () => {
    const result = readAudit(JSON.stringify(response), recipe)
    expect(result.proposal?.ingredientSections).toEqual(response.revision.ingredientSections)
    expect(result.proposal?.instructionSections).toEqual(response.revision.instructionSections)
    expect(result.proposal).not.toHaveProperty("notes")
    expect(readAudit(JSON.stringify({ ...response, revision: null }), recipe).proposal).toBeNull()
  })

  it.each([
    { version: 2 }, { recipeId: "other" }, { baseRevision: "old" }, { notes: ["replace"] },
    { revision: { ...response.revision, instructionSections: [] } },
    { revision: { ...response.revision, ingredientSections: [{ label: null, ingredients: [
      { item: "stock", amount: 1, unit: "cup", quantityV1: { kind: "invalid" } },
    ] }] } },
  ])("rejects incompatible responses %j", changes => {
    expect(() => readAudit(JSON.stringify({ ...response, ...changes }), recipe)).toThrow()
  })
})

it("qualifies selection scope and yield and flags changed recipes", () => {
  const saved = { selectedServings: 2, selectedCount: 1, sourceRevision: recipe.updated_at }
  expect(shoppingContribution(recipe)).toBeNull()
  expect(shoppingContribution(recipe, saved)).toBe("Selected ingredients added for 2 servings")
  expect(shoppingContribution(recipe, { ...saved, selectedCount: 2 })).toBe("Added for 2 servings")
  expect(shoppingContribution(recipe, { ...saved, sourceRevision: "old" })).toBe("Review changes in Shopping")
})
