import type { Id } from '../core/id.js'
import { Consumption } from './consumption.js'
import type { MealItem } from './meal-item.js'
import type { NutritionFacts } from './nutrients.js'

/**
 * "Ate this": one Consumption per food of a planned meal, each snapshotting the catalog
 * consumable's facts at `at`. Foods no longer in the catalog can't be logged (there are no
 * facts to snapshot) — they're counted in `missing` for the caller to say so.
 */
export function mealConsumptions(
  items: readonly MealItem[],
  lookup: (id: Id) => { id: Id; facts: NutritionFacts } | undefined,
  at: Date,
): { consumptions: Consumption[]; missing: number } {
  const consumptions: Consumption[] = []
  let missing = 0
  for (const item of items) {
    const food = lookup(item.consumableId)
    if (food === undefined) { missing += 1; continue }
    consumptions.push(new Consumption({ occurredAt: at, consumable: { id: food.id, nutrients: food.facts }, servings: item.servings }))
  }
  return { consumptions, missing }
}
