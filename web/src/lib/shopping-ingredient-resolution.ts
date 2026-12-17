import type {
  CanonicalIngredient,
  PackageV1,
  QuantityV1,
  RationalV1,
  ShoppingItem,
  ShoppingQuantity,
} from "@/types/database"
import { categorizeIngredient } from "./shopping-categories"
import {
  matchIngredientExclusionFamily,
  type IngredientExclusionFamily,
} from "./ingredient-exclusion-families"
import { getIngredientQuantityRange } from "./recipe-parser"
import {
  normalizeQuantityV1,
  normalizeScaleRatioV1,
  parseRationalLexeme,
  parseQuantityV1,
  rationalToNumber,
  readingAlternatives,
  resolveIngredientQuantity,
  scalePackageV1,
  scaleQuantityV1,
} from "./recipe-quantity"
import { flattenRecipeIngredients } from "./recipe-structure"
import {
  resolveShoppingIngredientSemantics,
  type ShoppingIngredientSemantics,
  type ShoppingQuantityKind,
} from './shopping-ingredient-semantics'
import {
  createShoppingPurchaseKey,
  normalizeShoppingPurchase,
  normalizeUnit,
} from "./shopping-list-normalization"

export type PurchaseKey = string
export type AggregateKey = string

export type { ShoppingQuantity } from '@/types/database'

export type ResolvedShoppingIngredient = {
  purchaseKey: PurchaseKey
  aggregateKey: AggregateKey
  displayName: string
  quantity: ShoppingQuantity | null
  familyKey: string
  preparation: string[]
  purchaseUnit: string
  quantityKind: ShoppingQuantityKind
  defaultCategoryKey: string
  defaultCategoryOrder: number
  pantryMatchKeys: PurchaseKey[]
  familyMatchPolicy: ShoppingIngredientSemantics['familyMatchPolicy']
  exclusionFamily?: IngredientExclusionFamily
  citrusPrep?: "juiced" | "zested"
  sourceOrdinal: number
  runtime: {
    amount: number
    unit: string
    shoppingCategory?: string
    alternatives?: string[]
    preserveExactFraction: boolean
    sourceAwareStructured: boolean
    exactQuantityV1?: ShoppingItem["exactQuantityV1"]
    exactPackageV1?: ShoppingItem["exactPackageV1"]
    exactAuthoredUnit?: string
    exactScaleV1?: RationalV1
    purchase: ReturnType<typeof normalizeShoppingPurchase>
  }
}

export type ResolveShoppingIngredientInput = {
  ingredient: CanonicalIngredient
  scale?: number
  exactScaleV1?: RationalV1
  recipeId?: string
  sourceOrdinal?: number
}

function explicitWholeCitrusPantryKey(item: string): PurchaseKey | null {
  const match = item
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .match(/^(?:fresh )?(lemon|lime) (?:juice|zest)$/)

  return match ? createShoppingPurchaseKey(match[1]) : null
}

export function createShoppingAggregateDiscriminator(
  recipeId: string | undefined,
  quantity: QuantityV1 | null,
  packageV1: PackageV1 | undefined,
  purchaseUnit: string
): readonly unknown[] | null {
  if (packageV1) {
    return [
      "package",
      recipeId || "unknown-recipe",
      packageV1.type,
      packageV1.size.value.numerator,
      packageV1.size.value.denominator,
      normalizeUnit(packageV1.size.unit),
    ]
  }
  if (quantity?.kind === "range") {
    return [
      "range",
      recipeId || "unknown-recipe",
      normalizeUnit(purchaseUnit),
      quantity.start.numerator,
      quantity.start.denominator,
      quantity.end.numerator,
      quantity.end.denominator,
    ]
  }
  return null
}

export function createShoppingAggregateKey(
  purchaseKey: PurchaseKey,
  discriminator: readonly unknown[] | null
): AggregateKey {
  return JSON.stringify(
    discriminator
      ? ['shopping-aggregate', 2, purchaseKey, discriminator]
      : ['shopping-aggregate', 2, purchaseKey]
  )
}

/**
 * The single canonical recipe-ingredient to Shopping-input boundary.
 *
 * The nested `runtime` fields are temporary compatibility output consumed by
 * the current generator. They keep PR 1 behavior-neutral and are not part of
 * the persisted Shopping document.
 */
export function resolveShoppingIngredient({
  ingredient,
  scale = 1,
  exactScaleV1,
  recipeId,
  sourceOrdinal = 0,
}: ResolveShoppingIngredientInput): ResolvedShoppingIngredient {
  const quantityRange = getIngredientQuantityRange(ingredient.amount)
  const resolved = resolveIngredientQuantity(ingredient)
  const structuredQuantity = normalizeQuantityV1(resolved.quantity)
  const validatedScale =
    normalizeScaleRatioV1(exactScaleV1) ||
    normalizeScaleRatioV1(parseRationalLexeme(String(scale))) ||
    undefined
  const structuredScale =
    structuredQuantity?.kind === "exact" ||
    structuredQuantity?.kind === "range"
      ? validatedScale
      : undefined
  const exactQuantity =
    structuredScale && structuredQuantity
      ? scaleQuantityV1(structuredQuantity, structuredScale)
      : structuredQuantity?.kind === 'qualitative' || structuredQuantity?.kind === 'unparsed'
        ? structuredQuantity
        : undefined
  const exactPackage =
    structuredScale && resolved.packageV1
      ? scalePackageV1(resolved.packageV1, structuredScale) || undefined
      : undefined
  const exactScalarAmount =
    exactQuantity?.kind === "exact"
      ? rationalToNumber(exactQuantity.value)
      : null
  const compatibilityUnit = exactPackage
    ? `${exactPackage.type} (${exactPackage.size.lexeme} ${exactPackage.size.authoredUnit})`
    : structuredQuantity?.kind === "range" && resolved.provenance === "original-text"
      ? resolved.authoredUnit
      : ingredient.unit || ""
  const requestedQuantityKind: ShoppingQuantityKind | undefined = exactPackage
    ? 'package'
    : structuredQuantity?.kind === 'range'
      ? 'range'
      : structuredQuantity?.kind === 'qualitative' ||
          structuredQuantity?.kind === 'unparsed'
        ? 'qualitative'
        : undefined
  const [fallbackCategoryKey] = categorizeIngredient(
    ingredient.item,
    ingredient.shoppingCategory
  )
  const purchase = normalizeShoppingPurchase({
    item: ingredient.item,
    amount: exactQuantity
      ? exactScalarAmount
      : typeof ingredient.amount === "number"
        ? ingredient.amount
        : quantityRange?.start ?? null,
    unit: exactQuantity ? compatibilityUnit : ingredient.unit || "",
    modifier: ingredient.modifier,
    quantityKind: requestedQuantityKind,
    fallbackCategoryKey,
  })
  const amount = exactQuantity
    ? purchase.purchaseQuantity ?? 0
    : (purchase.purchaseQuantity ?? 0) * scale
  const purchaseUnit = normalizeUnit(purchase.purchaseUnit || "")
  const alternativeSemantics = readingAlternatives(ingredient)
    ?.map((alternative) => resolveShoppingIngredientSemantics({ item: alternative }))
  const alternatives = alternativeSemantics
    ?.map((alternative) => alternative.purchaseName)
    .filter((alternative, index, values) =>
      alternative !== purchase.purchaseName &&
      values.indexOf(alternative) === index
    )
  const displayName = alternatives?.length
    ? `${purchase.purchaseName} (or ${alternatives.join(", ")})`
    : purchase.purchaseName
  const semantics = purchase.semantics
  const purchaseKey = semantics.purchaseKey
  const wholeCitrusPantryKey = explicitWholeCitrusPantryKey(ingredient.item)
  const pantryMatchKeys = [
    purchaseKey,
    ...(wholeCitrusPantryKey ? [wholeCitrusPantryKey] : []),
    ...(alternatives || []).map((alternative) =>
      createShoppingPurchaseKey(alternative)
    ),
  ].filter((value, index, values) => values.indexOf(value) === index)
  const defaultCategoryKey = ingredient.shoppingCategory
    ? fallbackCategoryKey
    : semantics.defaultCategoryKey
  const [, defaultCategoryOrder] = categorizeIngredient(
    displayName,
    defaultCategoryKey
  )
  const sourceAwareStructured =
    exactQuantity?.kind === "range" || Boolean(exactPackage)
  const discriminator = createShoppingAggregateDiscriminator(
    recipeId,
    structuredQuantity,
    resolved.packageV1,
    purchaseUnit
  )
  const exclusionFamily = matchIngredientExclusionFamily(ingredient)
  const citrusPreparations = semantics.preparation.filter(
    (preparation): preparation is 'juiced' | 'zested' =>
      preparation === 'juiced' || preparation === 'zested'
  )
  const citrusPrep =
    (purchase.purchaseName === "lemon" || purchase.purchaseName === "lime") &&
    purchaseUnit === "count" &&
    citrusPreparations.length === 1
      ? citrusPreparations[0]
      : undefined

  // A normalization default is a purchase estimate, never recipe evidence.
  // Recipe Detail uses "As needed" for a missing authored quantity too.
  const sourceQuantity = exactQuantity ||
    (purchase.originalQuantity == null && (purchase.purchaseQuantity == null ||
        purchase.purchaseQuantityIsEstimate)
      ? parseQuantityV1(semantics.preparation.filter(value =>
        ['to taste', 'for garnish', 'for serving', 'for topping', 'plus more'].includes(value)
      ).join(', ') || 'As needed', 'legacy-synthesized')
      : undefined)

  return {
    purchaseKey,
    aggregateKey: createShoppingAggregateKey(purchaseKey, discriminator),
    displayName,
    quantity:
      purchase.purchaseQuantity == null && !sourceQuantity && !exactPackage
        ? null
        : {
            amount: sourceQuantity && sourceQuantity.kind !== 'exact'
              ? null
              : amount,
            unit: purchaseUnit,
            exactQuantityV1: sourceQuantity,
            exactPackageV1: exactPackage,
            exactAuthoredUnit: resolved.authoredUnit || undefined,
          },
    purchaseUnit,
    familyKey: semantics.familyKey,
    preparation: [...new Set([
      ...semantics.preparation,
      ...(alternativeSemantics || [])
        .filter((alternative) => alternative.purchaseName === semantics.purchaseName)
        .flatMap((alternative) => alternative.preparation),
    ])].sort(),
    quantityKind: semantics.quantityKind,
    defaultCategoryKey,
    defaultCategoryOrder,
    pantryMatchKeys,
    familyMatchPolicy: semantics.familyMatchPolicy,
    exclusionFamily: exclusionFamily || undefined,
    citrusPrep,
    sourceOrdinal,
    runtime: {
      amount,
      unit: purchaseUnit,
      shoppingCategory: ingredient.shoppingCategory,
      alternatives,
      preserveExactFraction:
        purchase.purchaseQuantity === purchase.originalQuantity &&
        purchaseUnit === normalizeUnit(purchase.originalUnit || ""),
      sourceAwareStructured,
      exactQuantityV1: exactQuantity,
      exactPackageV1: sourceAwareStructured ? exactPackage : undefined,
      exactAuthoredUnit: resolved.authoredUnit,
      exactScaleV1: structuredScale,
      purchase,
    },
  }
}

export function resolveRecipeShoppingIngredients(
  ingredientSections: Parameters<typeof flattenRecipeIngredients>[0],
  options: Omit<ResolveShoppingIngredientInput, "ingredient" | "sourceOrdinal"> = {}
): ResolvedShoppingIngredient[] {
  return flattenRecipeIngredients(ingredientSections).map(
    (ingredient, sourceOrdinal) =>
      resolveShoppingIngredient({ ...options, ingredient, sourceOrdinal })
  )
}
