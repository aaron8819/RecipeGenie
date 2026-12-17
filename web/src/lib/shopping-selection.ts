import type { CanonicalIngredient, PantryItem, Recipe } from '@/types/database';
import {
  createShoppingRecipeEntry,
  shoppingIngredientDefaultBucket,
  type ShoppingDocumentV3,
  type ShoppingRecipeEntryV2,
} from './shopping-document';
import {
  assertRecipeScalingFeasible,
  getScalingBasis,
  selectedYieldRatio,
} from './recipe-quantity';
import { resolveShoppingIngredient } from './shopping-ingredient-resolution';
import { flattenRecipeIngredients } from './recipe-structure';

export interface ShoppingRecipeSelection {
  recipeId: string;
  selectedYield: number;
  ingredientOrdinals: number[];
  contentSnapshot: string;
}

// Canonicalize object keys because saved JSON and mapped recipes may differ in
// property order. Array order remains authoritative for source occurrences.
export function serializeShoppingSelection(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}

export function getShoppingRecipeSnapshot(recipe: Recipe): string {
  return serializeShoppingSelection({
    ingredientSections: recipe.ingredientSections,
    servings: recipe.servings,
    yieldMetadata: recipe.yield_metadata ?? null,
  });
}

export function createSelectedShoppingEntry(
  recipe: Recipe,
  selection: ShoppingRecipeSelection,
): ShoppingRecipeEntryV2 {
  if (
    selection.recipeId !== recipe.id ||
    selection.contentSnapshot !== getShoppingRecipeSnapshot(recipe)
  ) {
    throw new Error(
      `"${recipe.name}" changed. Close and reopen the selection to review its latest ingredients.`,
    );
  }
  const ingredients = flattenRecipeIngredients(recipe.ingredientSections);
  const ordinals = new Set(selection.ingredientOrdinals);
  if (
    !ordinals.size ||
    ordinals.size !== selection.ingredientOrdinals.length ||
    [...ordinals].some(
      (index) => !Number.isSafeInteger(index) || index < 0 || index >= ingredients.length,
    )
  ) {
    throw new Error(`Choose at least one ingredient for "${recipe.name}".`);
  }
  const basis = getScalingBasis(recipe.yield_metadata, recipe.servings);
  const ratio = selectedYieldRatio(selection.selectedYield, basis);
  assertRecipeScalingFeasible(
    ingredients.filter((_, index) => ordinals.has(index)),
    basis,
    selection.selectedYield,
  );
  // Filter source occurrences before resolving; packages/ranges retain their
  // original structured quantities and the central resolver owns semantics.
  let ordinal = 0;
  const selectedRecipe = {
    ...recipe,
    ingredientSections: recipe.ingredientSections.map((section) => ({
      ...section,
      ingredients: section.ingredients.filter(() => ordinals.has(ordinal++)),
    })),
  };
  return createShoppingRecipeEntry(
    selectedRecipe,
    (recipe.servings * selection.selectedYield) / basis,
    ratio,
  );
}

/** Canonical recipes retain explicit optional wording, not an optional boolean.
 * Do not infer it from garnish, serving instructions, ingredient names or prose.
 */
export function isShoppingIngredientOptional(label: string | null, modifier?: string): boolean {
  return (
    /^\s*optional(?:\s|$)/i.test(label ?? '') ||
    /\(\s*optional\s*\)\s*$/i.test(label ?? '') ||
    (modifier ?? '').split(/[,;]/).some(
      (part) =>
        part
          .trim()
          .replace(/^\(|\)$/g, '')
          .trim()
          .toLowerCase() === 'optional',
    )
  );
}

// Fallbacks are for review defaults only. Changing purchase keys would also
// change saved selections, aggregation, manual visibility and shopping commands.
function reviewMatch(ingredient: CanonicalIngredient, key: string): string | undefined {
  const item = ingredient.item.trim().toLowerCase();
  const modifier = ingredient.modifier?.trim().toLowerCase() ?? '';
  if (/^(?:adjust to taste|enough to coat)$/.test(modifier)) return item;
  if (item === 'ginger' && modifier === 'less if ground') return item;
  if (item === 'flour' && /^\(use \d+(?:\.\d+)? if .+\)$/.test(modifier)) return item;

  if (key === 'packed brown sugar') return 'brown sugar';
  if (key === 'pinch salt' || key === 'flaky salt') return 'salt';
  if (key === 'diamond crystal kosher salt') return 'kosher salt';
  if (/^ground (?:cinnamon|nutmeg|allspice|sumac)$/.test(key)) return key.slice(7);
  if (/^warm water \d+\s*[-–]\s*\d+\s*°?\s*[fc]$/.test(key)) return 'water';
  if (/^chilled (?:cooked |day old )+/.test(key)) {
    const rice = key.slice('chilled '.length);
    if (/^(?:cooked |day old )+(?:jasmine |basmati |long grain |white )?rice$/.test(rice)) return rice;
  }

  // Only correct the legacy spelling when the original line confirms it.
  if (key === 'cinammon' && /\bcinnamon\b/i.test(ingredient.originalText ?? '')) return 'cinnamon';
  return undefined;
}

export function legacyShoppingChoice(ingredient: CanonicalIngredient) {
  if (ingredient.alternatives?.length) return;
  const item = ingredient.item.trim().toLowerCase();
  const modifier = ingredient.modifier?.trim().toLowerCase();
  if (item === 'brown sugar or granulated sugar' && !modifier) {
    return { primary: 'brown sugar', alternative: 'granulated sugar' };
  }
  const alternative = modifier?.match(/^or\s+(.+)$/)?.[1];
  if (alternative) return { primary: item === 'hoisin' ? 'hoisin sauce' : item, alternative };
}

function reviewBucket(
  ingredient: CanonicalIngredient,
  recipeId: string,
  document: ShoppingDocumentV3,
  pantryItems: PantryItem[],
) {
  const resolved = resolveShoppingIngredient({ ingredient, recipeId });
  const bucket = shoppingIngredientDefaultBucket(resolved, document, pantryItems);
  if (bucket !== 'items') return bucket;

  const match = reviewMatch(ingredient, resolved.purchaseKey);
  if (match) {
    const candidate = resolveShoppingIngredient({
      ingredient: { item: match, amount: null, unit: '', alternatives: ingredient.alternatives },
      recipeId,
    });
    return shoppingIngredientDefaultBucket(candidate, document, pantryItems);
  }

  // These legacy choices were stored in free text. A pantry match for
  // the primary ingredient is sufficient, an exclusion for it is not.
  const choice = legacyShoppingChoice(ingredient);
  if (choice && pantryItems.some(row => row.item.trim().toLowerCase() === choice.primary)) {
    return 'already_have';
  }
  return bucket;
}

/** Source ordinals are stable across scaling, sections and alternatives. */
export function shoppingSelectionReasons(
  recipe: Recipe,
  document: ShoppingDocumentV3,
  pantryItems: PantryItem[],
): string[][] {
  return recipe.ingredientSections.flatMap((section) =>
    section.ingredients.map((ingredient) => {
      const bucket = reviewBucket(ingredient, recipe.id, document, pantryItems);
      return [
        ...(isShoppingIngredientOptional(section.label, ingredient.modifier) ? ['Optional'] : []),
        ...(bucket === 'already_have' ? ['In pantry'] : []),
        ...(bucket === 'excluded' ? ['Excluded'] : []),
      ];
    }),
  );
}

export function initialShoppingSelection(
  recipe: Recipe,
  saved?: ShoppingRecipeEntryV2,
  defaultScale = 1,
  reasons: string[][] = [],
): { selection: ShoppingRecipeSelection; notice?: string } {
  const basis = getScalingBasis(recipe.yield_metadata, recipe.servings);
  const desiredYield =
    basis *
    (saved ? Number(saved.scaleV1.numerator) / Number(saved.scaleV1.denominator) : defaultScale);
  let selectedYield = desiredYield;
  let notice: string | undefined;
  try {
    selectedYieldRatio(selectedYield, basis);
  } catch {
    selectedYield = Math.min(basis, 100);
    notice = 'The saved scale is outside supported yield limits. Review the new yield.';
  }
  const selection: ShoppingRecipeSelection = {
    recipeId: recipe.id,
    selectedYield,
    ingredientOrdinals: flattenRecipeIngredients(recipe.ingredientSections).map(
      (_, index) => index,
    ),
    contentSnapshot: getShoppingRecipeSnapshot(recipe),
  };
  const freshSelection = {
    ...selection,
    ingredientOrdinals: selection.ingredientOrdinals.filter((index) => !reasons[index]?.length),
  };
  if (!saved || notice) return { selection: freshSelection, notice };
  const full = createShoppingRecipeEntry(recipe, saved.selectedServings, saved.scaleV1);
  if (
    serializeShoppingSelection(full.ingredients) === serializeShoppingSelection(saved.ingredients)
  ) {
    return { selection };
  }
  if (saved.sourceEvidence?.history === 'captured') {
    const ordinals = saved.sourceEvidence.occurrences.map((source) => source.ordinal);
    try {
      const recovered = { ...selection, ingredientOrdinals: ordinals };
      const expected = createSelectedShoppingEntry(recipe, recovered);
      if (
        serializeShoppingSelection(expected.ingredients) ===
          serializeShoppingSelection(saved.ingredients) &&
        saved.sourceEvidence.sourceRevision === recipe.updated_at
      )
        return { selection: recovered };
    } catch {
      /* Changed sources use the explicit review fallback below. */
    }
  }
  const matched: number[] = [];
  for (const ingredient of saved.ingredients) {
    const matches = full.ingredients.flatMap((candidate, index) =>
      serializeShoppingSelection(candidate) === serializeShoppingSelection(ingredient)
        ? [index]
        : [],
    );
    if (matches.length !== 1 || matched.includes(matches[0])) {
      return {
        selection: freshSelection,
        notice:
          'Saved ingredients cannot be matched safely to this recipe. Review fresh defaults before updating Shopping.',
      };
    }
    matched.push(matches[0]);
  }
  if (!matched.length) {
    return {
      selection: freshSelection,
      notice: 'The saved contribution is empty. Review a fresh ingredient selection.',
    };
  }
  return { selection: { ...selection, ingredientOrdinals: matched } };
}

/** Reconstruct commands from owner-scoped recipe inputs; never trust resolved ingredients. */
export function reconstructShoppingEntry(
  recipe: Recipe,
  entry: ShoppingRecipeEntryV2,
  selections?: ShoppingRecipeSelection[],
): ShoppingRecipeEntryV2 {
  if (!selections) return createShoppingRecipeEntry(recipe, entry.selectedServings, entry.scaleV1);
  const selection = selections.find((s) => s.recipeId === recipe.id);
  if (!selection) throw new Error('Missing source selection.');
  return createSelectedShoppingEntry(recipe, selection);
}
