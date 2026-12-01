import type { Id } from '../core/id.js'
import type { MealItem } from './meal-item.js'
import { NUTRIENT_METRICS, type NutritionAmounts } from './nutrients.js'

/**
 * Sum per-serving facts × servings across a meal's items. Items whose consumable isn't
 * known are skipped and counted, so a caller can say "totals exclude 1 unknown food".
 */
export function mealNutrients(
  items: readonly MealItem[],
  lookup: (id: Id) => { facts: NutritionAmounts } | undefined,
): { totals: NutritionAmounts; missing: number } {
  const totals: NutritionAmounts = {}
  let missing = 0
  for (const item of items) {
    const facts = lookup(item.consumableId)?.facts
    if (facts === undefined) { missing += 1; continue }
    for (const [field] of NUTRIENT_METRICS) {
      const v = facts[field]
      if (v !== undefined) totals[field] = Math.round(((totals[field] ?? 0) + v * item.servings) * 100) / 100
    }
  }
  return { totals, missing }
}
