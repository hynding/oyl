import { DomainError } from '../core/domain-error.js'
import { Id } from '../core/id.js'

/** One food in a meal: a catalog consumable and how many of its servings. */
export interface MealItem {
  readonly consumableId: Id
  readonly servings: number
}

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export const MEAL_TYPES: readonly MealType[] = ['breakfast', 'lunch', 'dinner', 'snack']

/** Validate one item shape (an id string or Id, positive servings). */
export function parseMealItem(shape: unknown): MealItem {
  if (typeof shape !== 'object' || shape === null) throw new DomainError('MALFORMED_JSON', 'not a meal item')
  const { consumableId, servings } = shape as Record<string, unknown>
  if (typeof consumableId !== 'string') throw new DomainError('MALFORMED_JSON', 'a meal item needs a consumableId')
  let id: Id
  try { id = Id.of(consumableId) } catch { throw new DomainError('MALFORMED_JSON', `meal item has a malformed consumableId: "${consumableId}"`) }
  if (typeof servings !== 'number' || !Number.isFinite(servings) || servings <= 0) {
    throw new DomainError('INVALID_QUANTITY', `servings must be a positive finite number, got ${String(servings)}`)
  }
  return { consumableId: id, servings }
}

export function mealItemToJSON(i: MealItem): Record<string, unknown> {
  return { consumableId: i.consumableId, servings: i.servings }
}

export function assertMealType(value: unknown): MealType {
  if (!(MEAL_TYPES as readonly unknown[]).includes(value)) throw new DomainError('MALFORMED_JSON', `unknown meal type: ${String(value)}`)
  return value as MealType
}

/** Step servings by ±½, never below ½ (2 dp, so repeated steps don't drift). */
export function stepServings(servings: number, direction: 1 | -1): number {
  return Math.max(0.5, Math.round((servings + 0.5 * direction) * 100) / 100)
}
