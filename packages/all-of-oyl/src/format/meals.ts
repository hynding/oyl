import type { MealItem } from '../nutrition/meal-item.js'

const FRACTIONS: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' }

/** Servings as people say them: 1, 1½, ½, 2¼ (other values to 2 dp). */
export function formatServings(servings: number): string {
  const whole = Math.floor(servings)
  const frac = Math.round((servings - whole) * 100) / 100
  if (frac === 0) return String(whole)
  const glyph = FRACTIONS[String(frac)]
  if (glyph === undefined) return String(Math.round(servings * 100) / 100)
  return whole === 0 ? glyph : `${whole}${glyph}`
}

/**
 * One food in a meal: "1½ × Banana (1 medium)". `food` is the catalog entry when known
 * (its household serving rides `facts.servingSize.household`); unknown foods read "Unknown food".
 */
export function mealItemLine(item: MealItem, food: { name: string; facts?: { servingSize?: { household?: string } } } | undefined): string {
  const household = food?.facts?.servingSize?.household
  return `${formatServings(item.servings)} × ${food?.name ?? 'Unknown food'}${household ? ` (${household})` : ''}`
}
