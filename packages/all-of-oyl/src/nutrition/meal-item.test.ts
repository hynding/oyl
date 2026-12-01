import { describe, expect, it } from 'vitest'
import { DomainError } from '../core/domain-error.js'
import { assertMealType, mealItemToJSON, parseMealItem, stepServings } from './meal-item.js'

const cid = '00000000-0000-4000-8000-000000000031'
const code = (fn: () => unknown) => { try { fn(); return undefined } catch (e) { return (e as DomainError).code } }

describe('meal items', () => {
  it('parses and serializes an item', () => {
    const item = parseMealItem({ consumableId: cid, servings: 1.5 })
    expect(mealItemToJSON(item)).toEqual({ consumableId: cid, servings: 1.5 })
  })

  it('rejects a missing or malformed id and non-positive servings', () => {
    expect(code(() => parseMealItem(null))).toBe('MALFORMED_JSON')
    expect(code(() => parseMealItem({ servings: 1 }))).toBe('MALFORMED_JSON')
    expect(code(() => parseMealItem({ consumableId: 'nope', servings: 1 }))).toBe('MALFORMED_JSON')
    for (const servings of [0, -1, NaN, '1']) expect(code(() => parseMealItem({ consumableId: cid, servings }))).toBe('INVALID_QUANTITY')
  })

  it('knows the four meal types', () => {
    expect(assertMealType('snack')).toBe('snack')
    expect(code(() => assertMealType('brunch'))).toBe('MALFORMED_JSON')
  })

  it('steps servings by a half, never below a half', () => {
    expect(stepServings(1, 1)).toBe(1.5)
    expect(stepServings(1, -1)).toBe(0.5)
    expect(stepServings(0.5, -1)).toBe(0.5)
    expect(stepServings(0.75, 1)).toBe(1.25)
  })
})
