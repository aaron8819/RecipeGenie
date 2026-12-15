import type { Recipe } from '@/types/database';
import {
  createShoppingRecipeEntry,
  type ShoppingDocumentV3,
  type ShoppingRecipeIngredientV2,
} from '@/lib/shopping-document';
import type { ShoppingRecipeSelection } from '@/lib/shopping-selection';
import { flattenRecipeIngredients } from '@/lib/recipe-structure';
import { getScalingBasis, selectedYieldRatio } from '@/lib/recipe-quantity';
import { getCategoryByKey } from '@/lib/shopping-categories';
import { shoppingMaterialKey } from '@/lib/shopping-coverage-runtime';
import { initializedCategory } from '@/lib/shopping-initialization';
import { sumShoppingRequirements } from '@/lib/shopping-extra-quantities';
import { formatShoppingQuantityPart } from '@/lib/shopping-quantity-display';

type Part = {
  recipeId: string;
  ordinal: number;
  checked: boolean;
  quantity: ShoppingRecipeIngredientV2['quantity'];
};

type Aisle = {
  name: string;
  order: number;
  rows: Map<string, { name: string; parts: Part[] }>;
};

interface PlanAislesProps {
  document: ShoppingDocumentV3;
  recipes: Recipe[];
  drafts: Record<string, { enabled: boolean; selection: ShoppingRecipeSelection }>;
  reasons: Record<string, string[][]>;
  disabled: boolean;
  onChange: (parts: Part[], checked: boolean) => void;
}

function quantityLabel(parts: Part[]) {
  const amounts = parts.map(part => part.quantity);
  if (amounts.length === 1) return amounts[0] ? formatShoppingQuantityPart(amounts[0]) : '';
  const labels = sumShoppingRequirements(amounts).map(part => {
    // The shared exact sum uses teaspoons. Offer familiar measures for whole tablespoons
    // and quarter cups without rounding, converting ranges or combining packages.
    if (part.unit === 'tsp' && part.amount && part.exactQuantityV1?.kind === 'exact' &&
        !part.exactPackageV1 && !part.exactQuantityV1.qualifier && part.exactQuantityV1.value.denominator === '1') {
      if (part.amount % 12 === 0) return formatShoppingQuantityPart({ unit: 'cup', amount: part.amount / 48 });
      if (part.amount % 3 === 0) return formatShoppingQuantityPart({ unit: 'tbsp', amount: part.amount / 3 });
    }
    return formatShoppingQuantityPart(part);
  }).filter(Boolean);
  const count = labels.filter(label => label.toLowerCase() === 'as needed').length;
  if (count < 2) return labels.join(' + ');
  const measured = labels.filter(label => label.toLowerCase() !== 'as needed');
  return [...measured, `As needed × ${count}`].join(' + ');
}

function planAisles({ document, recipes, drafts, reasons }: PlanAislesProps) {
  const aisles = new Map<string, Aisle>();
  const preferences = document.preferences;
  for (const recipe of recipes) {
    const draft = drafts[recipe.id];
    if (!draft.enabled) continue;
    const { selectedYield, ingredientOrdinals } = draft.selection;
    const basis = getScalingBasis(recipe.yield_metadata, recipe.servings);
    const ratio = selectedYieldRatio(selectedYield, basis);
    const entry = createShoppingRecipeEntry(recipe, (recipe.servings * selectedYield) / basis, ratio);
    const source = flattenRecipeIngredients(recipe.ingredientSections);
    entry.ingredients.forEach((item, ordinal) => {
      const purchase = item.purchaseKey;
      const category = initializedCategory(document, purchase);
      const key = category === 'legacy-placement' ? item.defaultCategoryKey : category;
      const group = getCategoryByKey(key, preferences.customCategories);
      const index = preferences.categoryOrder.indexOf(key);
      const reason = reasons[recipe.id][ordinal]?.join(' · ');
      const name = reason || group?.name || 'Other';
      const order = reason ? Infinity : index < 0 ? preferences.categoryOrder.length + (group?.order ?? 999) : index;
      const aisle: Aisle = aisles.get(name) ?? { name, order, rows: new Map() };
      aisles.set(name, aisle);
      const material = shoppingMaterialKey(purchase, source[ordinal].alternatives);
      const rowKey = JSON.stringify([purchase, material]);
      const row = aisle.rows.get(rowKey) ?? { name: item.displayName, parts: [] as Part[] };
      row.parts.push({ recipeId: recipe.id, ordinal, checked: ingredientOrdinals.includes(ordinal), quantity: item.quantity });
      aisle.rows.set(rowKey, row);
    });
  }
  return [...aisles.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

export function PlanAisles(props: PlanAislesProps) {
  let aisles: Aisle[];
  try {
    aisles = planAisles(props);
  } catch {
    return <p role="alert">Review servings and quantities in By recipe before using the aisle view.</p>;
  }

  return (
    <fieldset className="min-w-0 space-y-4" disabled={props.disabled}>
      {aisles.map(aisle => {
        const rows = [...aisle.rows.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name));
        const parts = rows.flatMap(([, row]) => row.parts);
        const all = parts.every(part => part.checked);
        return (
          <section key={aisle.name}>
            <div className="flex items-center justify-between gap-2 border-b border-border-warm">
              <h3 className="font-display text-xl font-medium">{aisle.name}</h3>
              <button type="button" className="min-h-11 shrink-0 px-1 text-sm font-semibold text-primary"
                aria-label={`${all ? 'Clear' : 'Check all'} in ${aisle.name}`}
                onClick={() => props.onChange(parts, !all)}>
                {all ? 'Clear' : 'Check all'}
              </button>
            </div>
            {rows.map(([key, row]) => {
              const selected = row.parts.filter(part => part.checked);
              const partial = selected.length > 0 && selected.length < row.parts.length;
              return (
                <label key={key} className="flex min-h-14 cursor-pointer items-center gap-3 border-b border-border-warm/70 py-2">
                  <input type="checkbox" className="size-5 shrink-0 accent-primary"
                    ref={input => { if (input) input.indeterminate = partial; }}
                    checked={selected.length === row.parts.length}
                    onChange={event => props.onChange(row.parts, event.target.checked)} />
                  <span className="min-w-0 flex-1 text-base font-medium [overflow-wrap:anywhere]">
                    {row.name}
                    {partial && <small className="block text-muted-foreground">{selected.length} of {row.parts.length} selected</small>}
                  </span>
                  <span className="max-w-[42%] text-right text-sm tabular-nums text-foreground/80 [overflow-wrap:anywhere]">
                    {quantityLabel(selected.length ? selected : row.parts)}
                  </span>
                </label>
              );
            })}
          </section>
        );
      })}
      {!aisles.length && <p>Choose meals in By recipe to review their ingredients.</p>}
    </fieldset>
  );
}
