import { recipes } from '../../fixtures/recipes'
import { filterRecipes, findRecipe } from './collection'
import type { Filters } from './route-state'
export function listRecipes(f: Filters) {
  return filterRecipes(recipes, f)
}
export function getRecipe(id: string) {
  return findRecipe(recipes, id)
}
export const owner = 'sample'
export { journal } from '../../fixtures/journal'

export function shoppingDishes(source = recipes, archived: string[] = []) {
  return source.map(({ id, name, photo, ingredients, yield: count, revision }) => ({
    revision,
    archived: archived.includes(id),
    yield: count,
    id,
    name,
    photo,
    ingredients: ingredients.flatMap((group) =>
      group.items.map((i) => ({
        ...i,
        section: group.label,
        optional:
          /^optional\b|\(optional\)$/i.test(group.label ?? '') || /\boptional\b/i.test(i.name),
      }))
    ),
  }))
}
