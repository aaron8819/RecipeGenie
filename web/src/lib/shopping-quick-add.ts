import { isAlreadyInShoppingListError } from './shopping-feedback';
import { createShoppingManualItemId } from './shopping-row-reference';
import { parseQuantityV1 } from './recipe-quantity';
import type { ClipboardEvent } from 'react';
import type { QuantityV1 } from '@/types/database';

export type QuickAddItem = {
  itemName: string;
  amount?: number;
  unit?: string;
  exactQuantityV1?: Extract<QuantityV1, { kind: 'exact' }>;
};

// Require a complete quantity and a separate product name. Preserve 2% milk and 12-pack labels.
const leadingAmount = /^(\d+\s+\d+\/\d+|\d+\/\d+|(?:\d+\s*)?[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\d+(?:\.\d+)?)(?:\s*(lbs?|pounds?|oz|ounces?|kgs?|kilograms?|grams?|g|ml|milliliters?|liters?|l|gallons?|gal|pints?|pt|quarts?|qt|cups?|teaspoons?|tablespoons?|tsp|tbsp|bags?|box(?:es)?|cans?|jars?|bottles?|cartons?|packs?|packages?|pkgs?|bunches|bunch|dozen|heads?|cloves?|loaves|loaf|rolls?))?\s+(.+)$/i;

export function parseShoppingItem(itemName: string): QuickAddItem {
  const match = leadingAmount.exec(itemName);
  if (!match) return { itemName };
  const [, amount, unit, rest] = match;
  const name = unit ? rest.replace(/^of\s+/i, '') : rest;
  if (!unit && /^(?:\d|\(\s*\d|x\s*\d)/i.test(name)) return { itemName };
  if (/^(?:[-–—/%]|up\b|spice\b|in\s+1\b)/i.test(name)) return { itemName };
  const quantity = parseQuantityV1(amount.replace(/\s+(?=[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/, ''));
  if (quantity.kind !== 'exact' || quantity.value.numerator === '0') return { itemName };
  return {
    itemName: name,
    amount: Number(quantity.value.numerator) / Number(quantity.value.denominator),
    ...(unit && { unit }),
    exactQuantityV1: quantity,
  };
}

export function shoppingDraftItems(text: string) {
  return text.split(/[,\r\n]+/).map(item => item.trim().replace(/^(?:[-*•□☐]|\[ \])\s+/, '')).filter(Boolean);
}

// Single-line inputs normally discard line breaks, joining unrelated purchases.
export function pasteShoppingList(event: ClipboardEvent<HTMLInputElement>, setDraft: (text: string) => void) {
  const input = event.currentTarget;
  const text = event.clipboardData.getData('text/plain');
  if (input.readOnly || !/[\r\n]/.test(text)) return;
  event.preventDefault();
  const list = shoppingDraftItems(text).join(', ');
  setDraft(input.value.slice(0, input.selectionStart ?? 0) + list + input.value.slice(input.selectionEnd ?? input.value.length));
}

export async function addShoppingDraft(
  draft: string,
  add: (item: QuickAddItem & { rowId: string }) => Promise<unknown>,
) {
  const items = shoppingDraftItems(draft);
  const added: string[] = [];
  const duplicates: string[] = [];
  const failed: string[] = [];
  for (const itemName of items) {
    try {
      await add({ ...parseShoppingItem(itemName), rowId: createShoppingManualItemId() });
      added.push(itemName);
    } catch (error) {
      (isAlreadyInShoppingListError(error) ? duplicates : failed).push(
        itemName,
      );
    }
  }
  const messages: string[] = [];
  if (added.length)
    messages.push(
      added.length === 1
        ? `Added "${added[0]}" to shopping list`
        : `Added ${added.length} items to shopping list`,
    );
  if (duplicates.length)
    messages.push(
      duplicates.length === 1
        ? `"${duplicates[0]}" was already on the shopping list`
        : `${duplicates.length} items were already on the shopping list`,
    );
  if (failed.length)
    messages.push(
      failed.length === 1
        ? `Could not add "${failed[0]}"`
        : `Could not add ${failed.length} items`,
    );
  return {
    draft: failed.join(', '),
    tone: failed.length
      ? ('error' as const)
      : duplicates.length
        ? ('warning' as const)
        : ('success' as const),
    message:
      messages.join('; ') || 'Enter an item or paste a comma-separated list.',
  };
}
