import { Id } from '../core/id.js'
import { NAME_MAX, toSlug } from '../core/slug.js'
import { uuidV5 } from '../core/uuid-v5.js'
import { Consumable } from './consumable.js'
import { ConsumableProduct } from './consumable-product.js'
import { type NutrientUnit } from './nutrient-registry.js'
import { type NutritionAmounts, type NutritionFacts } from './nutrients.js'

/**
 * Seed foods from the oyl-data food database (served by `/api/food-db/*`) and how a picked
 * one becomes an ordinary catalog copy. Pure: no client or network imports.
 * Nutrient values on the wire are per 100 g/ml of `basis`, in oyl-data's units.
 */

export type SeedSource = 'off' | 'fdc' | 'manual'

/** A search hit (`GET /food-db/search`). */
export interface SeedFoodSummary {
  id: string
  kind: 'product' | 'generic'
  name: string
  brand?: string
  basis: '100g' | '100ml'
  serving?: { size: number; unit: 'g' | 'ml'; description?: string }
  per100: { energy?: number; protein?: number; carbohydrate?: number; fat?: number }
  source: SeedSource
}

/** A whole food (`GET /food-db/foods/:id`, `/food-db/barcodes/:code`). */
export interface SeedFood extends Omit<SeedFoodSummary, 'per100'> {
  gtin?: string
  quantity?: string
  netGrams?: number
  servingsPerContainer?: number
  ingredientsText?: string
  allergens: string[]
  categories: string[]
  nutrients: Record<string, { per100: number; perServing?: number }>
  portions: Array<{ description: string; grams: number }>
  sourceRef: { id: string; url?: string; modified?: string }
}

/** One way to size a copy. `labelStated` marks the serving printed on the product's label. */
export interface SeedServing {
  key: string
  label: string
  amount: number
  unit: 'g' | 'ml'
  household?: string
  labelStated: boolean
}

/**
 * oyl-data nutrient id → OYL registry nutrient (D3). `unit` is oyl-data's; it equals the
 * registry's canonical unit for every row, so values copy across unconverted. `field` is set
 * for the mandatory label nutrients; the rest go to `additional`. Water is deliberately absent
 * (OYL's `waterMl` is what you drank), as is everything the registry doesn't know.
 */
export const SEED_NUTRIENTS: ReadonlyArray<{ id: string; unit: NutrientUnit; slug: string; field?: keyof NutritionAmounts }> = [
  { id: 'energy', unit: 'kcal', slug: 'calories', field: 'calories' },
  { id: 'fat', unit: 'g', slug: 'total-fat', field: 'totalFat' },
  { id: 'fat_saturated', unit: 'g', slug: 'saturated-fat', field: 'saturatedFat' },
  { id: 'fat_trans', unit: 'g', slug: 'trans-fat', field: 'transFat' },
  { id: 'cholesterol', unit: 'mg', slug: 'cholesterol', field: 'cholesterol' },
  { id: 'sodium', unit: 'mg', slug: 'sodium', field: 'sodium' },
  { id: 'carbohydrate', unit: 'g', slug: 'total-carbohydrate', field: 'totalCarbohydrate' },
  { id: 'fiber', unit: 'g', slug: 'dietary-fiber', field: 'dietaryFiber' },
  { id: 'sugars', unit: 'g', slug: 'total-sugars', field: 'totalSugars' },
  { id: 'sugars_added', unit: 'g', slug: 'added-sugars', field: 'addedSugars' },
  { id: 'protein', unit: 'g', slug: 'protein', field: 'protein' },
  { id: 'vitamin_d', unit: 'mcg', slug: 'vitamin-d', field: 'vitaminD' },
  { id: 'calcium', unit: 'mg', slug: 'calcium', field: 'calcium' },
  { id: 'iron', unit: 'mg', slug: 'iron', field: 'iron' },
  { id: 'potassium', unit: 'mg', slug: 'potassium', field: 'potassium' },
  { id: 'fat_monounsaturated', unit: 'g', slug: 'monounsaturated-fat' },
  { id: 'fat_polyunsaturated', unit: 'g', slug: 'polyunsaturated-fat' },
  { id: 'vitamin_a', unit: 'mcg', slug: 'vitamin-a' },
  { id: 'vitamin_c', unit: 'mg', slug: 'vitamin-c' },
]

/**
 * Namespace for copy ids. Copies are named, not random: `consumable|<sourceId>|<amount>|<unit>`
 * and `product|<sourceId>`. Two clients copying the same food (and serving) at the same moment
 * therefore write the SAME record ids, and the backends converge them onto one row — the
 * product through the UPC dedupe, the consumable because a PUT of someone else's record id is
 * refused (404, which the outbox settles) instead of making a second row. Never change these
 * strings or the namespace: existing copies would stop matching their re-copies.
 */
const COPY_NAMESPACE = 'bd856114-e779-464c-9ecc-4339d689ff6a'

/** Attribution texts from oyl-data's LICENSE-DATA.md (D7). */
export const SEED_SOURCES = {
  off: {
    label: 'Open Food Facts',
    text: 'Contains data from Open Food Facts (https://openfoodfacts.org), ODbL 1.0.',
    url: 'https://opendatacommons.org/licenses/odbl/1-0/',
  },
  fdc: { label: 'USDA', text: 'Source: USDA FoodData Central.', url: 'https://fdc.nal.usda.gov' },
} as const

/** "Open Food Facts" / "USDA" for a copied item's `sourceId`; undefined otherwise. */
export function sourceLabel(sourceId: string | undefined): string | undefined {
  const prefix = sourceId?.split(':', 1)[0]
  return prefix === 'off' || prefix === 'fdc' ? SEED_SOURCES[prefix].label : undefined
}

/** GTIN-14 → the UPC the catalog stores: leading zeros stripped, then padded back to 12 (UPC-A). */
export function canonicalUpc(gtin: string): string {
  return gtin.replace(/^0+/, '').padStart(12, '0')
}

/**
 * How a food can be sized.
 * - Product: exactly one option — its label serving, else 100 g/ml of its basis. A label serving
 *   in ml on a per-100 g basis (or vice versa) is only usable when the label states every value
 *   per serving: deriving it would assume a density.
 * - Generic: each portion, then 100 g (portions are in grams, so a 100 ml generic offers 100 ml only).
 */
export function servingOptions(food: SeedFood): SeedServing[] {
  const basisUnit = food.basis === '100ml' ? 'ml' : 'g'
  const per100: SeedServing = { key: food.basis, label: `100 ${basisUnit}`, amount: 100, unit: basisUnit, labelStated: false }
  if (food.kind === 'product') {
    const s = food.serving
    if (s !== undefined && s.size > 0 && (s.unit === basisUnit || everyMappedValueStated(food))) {
      const label = s.description ?? `${s.size} ${s.unit}`
      return [{ key: 'serving', label, amount: s.size, unit: s.unit, household: label, labelStated: true }]
    }
    return [per100]
  }
  if (basisUnit === 'ml') return [per100]
  const portions = food.portions
    .map((p, i): SeedServing | null =>
      p.grams > 0
        ? { key: `portion:${i}`, label: `${p.description} (${round2(p.grams)} g)`, amount: p.grams, unit: 'g', household: p.description, labelStated: false }
        : null,
    )
    .filter((p): p is SeedServing => p !== null)
  return [...portions, per100]
}

/**
 * The catalog copy of `food` sized by the serving `servingKey` (from `servingOptions`):
 * a Consumable, plus a linked ConsumableProduct for packaged products. Facts are per that
 * serving — label-stated per-serving values where the label gives them, else per100 × size / 100 —
 * rounded to 2 decimals. Ids are derived from the food and serving (see COPY_NAMESPACE), so the
 * same pick anywhere yields the same records; reusing a copy already in the catalog is the
 * caller's job.
 */
export function toCatalogRecords(
  food: SeedFood,
  servingKey: string,
  release?: string,
): { consumable: Consumable; product?: ConsumableProduct } {
  const options = servingOptions(food)
  const index = options.findIndex((o) => o.key === servingKey)
  if (index < 0) throw new Error(`no serving "${servingKey}" for ${food.id}`)
  const serving = options[index]!
  const facts = factsFor(food, serving)
  const source = { sourceId: food.id, ...(release !== undefined ? { sourceRelease: release } : {}) }
  const allergens = food.allergens.length > 0 ? { allergens: food.allergens } : {}

  const suffix =
    food.kind === 'product'
      ? food.brand !== undefined ? ` — ${food.brand}` : ''
      : index === 0 ? '' : ` (${serving.household ?? serving.label})`
  const name = fitName(food.name, suffix)
  const size = facts.servingSize!
  const consumable = new Consumable({
    id: Id.of(uuidV5(COPY_NAMESPACE, `consumable|${food.id}|${size.amount}|${size.unit}`)),
    name, slug: toSlug(name), facts, ...allergens, ...source,
  })
  if (food.kind !== 'product') return { consumable }

  const product = new ConsumableProduct({
    id: Id.of(uuidV5(COPY_NAMESPACE, `product|${food.id}`)),
    consumableId: consumable.id,
    name: fitName(food.name, ''),
    ...(food.brand !== undefined ? { brand: food.brand } : {}),
    ...(food.gtin !== undefined ? { upc: canonicalUpc(food.gtin) } : {}),
    ...(food.netGrams !== undefined ? { netWeight: { amount: food.netGrams, unit: 'g' } } : {}),
    // the label's count is per label serving; it means nothing for a 100 g copy
    ...(serving.labelStated && food.servingsPerContainer !== undefined ? { servingsPerContainer: food.servingsPerContainer } : {}),
    facts,
    ...allergens,
    ...source,
  })
  return { consumable, product }
}

function everyMappedValueStated(food: SeedFood): boolean {
  return SEED_NUTRIENTS.every((n) => {
    const v = food.nutrients[n.id]
    return v === undefined || v.perServing !== undefined
  })
}

function factsFor(food: SeedFood, serving: SeedServing): NutritionFacts {
  const facts: NutritionFacts = {}
  const additional: Array<{ slug: string; amount: number }> = []
  for (const n of SEED_NUTRIENTS) {
    const v = food.nutrients[n.id]
    if (v === undefined) continue
    const amount = round2(serving.labelStated && v.perServing !== undefined ? v.perServing : (v.per100 * serving.amount) / 100)
    if (n.field !== undefined) facts[n.field] = amount
    else additional.push({ slug: n.slug, amount })
  }
  if (additional.length > 0) facts.additional = additional
  facts.servingSize = {
    amount: round2(serving.amount),
    unit: serving.unit,
    ...(serving.household !== undefined ? { household: serving.household } : {}),
  }
  return facts
}

/** `base + suffix`, shortening `base` (with an ellipsis) so the whole stays within NAME_MAX. */
function fitName(base: string, suffix: string): string {
  if (base.length + suffix.length <= NAME_MAX) return base + suffix
  const room = Math.max(1, NAME_MAX - suffix.length - 1)
  return `${base.slice(0, room).trimEnd()}…${suffix}`.slice(0, NAME_MAX)
}

/** Half-up to 2 decimals on the decimal value (0.495 → 0.5), not its binary approximation. */
function round2(x: number): number {
  if (Math.abs(x) < 1e-6) return 0
  const clean = Number(x.toPrecision(12))
  return Number(`${Math.round(Number(`${clean}e2`))}e-2`)
}
