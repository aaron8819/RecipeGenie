import type { Recipe } from "@/types/database"

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
}

// Search the same collection the cook is browsing. Treat punctuation literally.
export function searchRecipes(recipes: Recipe[], query?: string | null) {
  if (!query?.trim()) return recipes
  const terms = normalize(query.trim()).split(/\s+/)
  return recipes.filter(recipe => {
    const fields = [recipe.name, recipe.category, ...(recipe.tags ?? [])]
    for (const section of recipe.ingredientSections ?? []) {
      for (const line of section.ingredients ?? []) {
        fields.push(line.item, ...(line.alternatives ?? []))
      }
    }
    const text = normalize(fields.join(" "))
    return terms.every(term => text.includes(term))
  })
}
