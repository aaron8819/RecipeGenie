import type { ParsedRecipe } from './recipe-parser';
import { normalizeRecipeShareSnapshot } from './recipe-data-validation';
import type { Recipe } from '@/types/database';
import { flattenRecipeIngredients } from '@/lib/recipe-structure';
import { recipeIngredientText } from '@/lib/recipe-plain-text';
import { getAuthoredYieldText } from '@/lib/recipe-quantity';

/**
 * Convert recipes to Schema.org/Recipe JSON-LD format.
 */
export function recipesToSchemaOrg(
  recipes: Recipe[]
): Record<string, any>[] {
  return recipes.map((recipe) => ({
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: recipe.name,
    recipeCategory: recipe.category,
    recipeYield: getAuthoredYieldText(
      recipe.yield_metadata,
      recipe.servings
    ),
    ...(recipe.image_url
      ? { image: recipe.image_url }
      : {}),
    ...(recipe.tags && recipe.tags.length > 0
      ? { keywords: recipe.tags.join(', ') }
      : {}),
    ...(recipe.prep_time_minutes
      ? { prepTime: minutesToDuration(recipe.prep_time_minutes) }
      : {}),
    ...(recipe.cook_time_minutes
      ? { cookTime: minutesToDuration(recipe.cook_time_minutes) }
      : {}),
    ...(recipe.total_time_minutes
      ? { totalTime: minutesToDuration(recipe.total_time_minutes) }
      : {}),
    recipeIngredient: flattenRecipeIngredients(
      recipe.ingredientSections
    ).map(ingredient => recipeIngredientText(ingredient, 1, 1)),
    recipeInstructions: recipeInstructionsToSchemaOrg(recipe),
    recipeGenieData: {
      version: 2,
      tags: recipe.tags ?? [],
      prepTimeMinutes: recipe.prep_time_minutes ?? null,
      cookTimeMinutes: recipe.cook_time_minutes ?? null,
      totalTimeMinutes: recipe.total_time_minutes ?? null,
      servings: recipe.servings,
      yieldMetadata: recipe.yield_metadata ?? null,
      ingredientSections: recipe.ingredientSections,
      instructionSections: recipe.instructionSections,
    },
    dateCreated: recipe.created_at,
    dateModified: recipe.updated_at,
  }));
}

function recipeInstructionsToSchemaOrg(recipe: Recipe) {
  let position = 0;
  const toSteps = (steps: string[]) => steps.map((step) => ({
    '@type': 'HowToStep',
    position: ++position,
    text: step,
  }));

  if (
    recipe.instructionSections.length === 1 &&
    recipe.instructionSections[0].label === null
  ) {
    return toSteps(recipe.instructionSections[0].steps);
  }

  return recipe.instructionSections.map((section) => ({
    '@type': 'HowToSection',
    ...(section.label ? { name: section.label } : {}),
    itemListElement: toSteps(section.steps),
  }));
}

function minutesToDuration(minutes: number): string {
  if (minutes <= 0) return 'PT0M';

  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  const hoursPart = hours > 0 ? `${hours}H` : '';
  const minutesPart = remainder > 0 ? `${remainder}M` : '';
  return `PT${hoursPart}${minutesPart || (hoursPart ? '' : '0M')}`;
}

/**
 * Trigger a browser download of recipes as JSON-LD.
 */
export function downloadRecipesAsJson(
  recipes: Recipe[]
): void {
  const data = recipesToSchemaOrg(recipes);
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], {
    type: 'application/ld+json',
  });
  const url = URL.createObjectURL(blob);

  const today = new Date().toISOString().slice(0, 10);
  const filename =
    `recipe-genie-export-${today}.json`;

  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Earlier v2 exports wrote only the Schema.org durations produced above.
function historicalMinutes(value: unknown) {
  if (value == null) return null;
  const match = typeof value === 'string' && /^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(value);
  if (!match || (!match[1] && !match[2])) throw new Error('Invalid recipe duration.');
  return Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0);
}

// Standard exports create reviewed copies. Never take ownership, identity,
// image references or account settings from a pasted document.
export function parseRecipeExport(text: string): ParsedRecipe {
  if (text.length > 500_000) throw new Error('Paste one recipe at a time.')
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON. Paste one complete Recipe Genie export entry.');
  }
  if (Array.isArray(value)) {
    if (value.length !== 1) throw new Error('Paste one recipe object from the exported collection at a time.');
    value = value[0];
  }
  const data = value?.recipeGenieData;
  if (value?.['@type'] !== 'Recipe' || data?.version !== 2) {
    throw new Error('Expected a Recipe Genie v2 export. For an audit, use Replace text on the original recipe.');
  }
  const copy = normalizeRecipeShareSnapshot({
    name: value.name,
    category: value.recipeCategory,
    tags: data.tags ?? (typeof value.keywords === 'string' ? value.keywords.split(', ') : []),
    servings: data.servings,
    yield_metadata: data.yieldMetadata,
    ingredient_sections: data.ingredientSections,
    instruction_sections: data.instructionSections,
    prep_time_minutes: Object.hasOwn(data, 'prepTimeMinutes') ? data.prepTimeMinutes : historicalMinutes(value.prepTime),
    cook_time_minutes: Object.hasOwn(data, 'cookTimeMinutes') ? data.cookTimeMinutes : historicalMinutes(value.cookTime),
    total_time_minutes: Object.hasOwn(data, 'totalTimeMinutes') ? data.totalTimeMinutes : historicalMinutes(value.totalTime),
  }, 'persist');
  if (!copy?.ingredient_sections.length || !copy.instruction_sections.length) {
    throw new Error('Check the exported metadata, ingredients and steps before importing.');
  }
  return {
    name: copy.name,
    category: copy.category,
    tags: copy.tags,
    servings: copy.servings,
    yieldMetadata: copy.yield_metadata ?? undefined,
    ingredientSections: copy.ingredient_sections,
    instructionSections: copy.instruction_sections,
    metadata: {
      prepTimeMinutes: copy.prep_time_minutes ?? undefined,
      cookTimeMinutes: copy.cook_time_minutes ?? undefined,
      totalTimeMinutes: copy.total_time_minutes ?? undefined,
    },
    warnings: ['Saving creates a new recipe. Check for duplicates and confirm the category. Images, personal notes, favorites and history are not imported.'],
  };
}
