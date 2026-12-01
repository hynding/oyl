import { describe, expect, it } from 'vitest'
import { Id } from '../core/id.js'
import { formatServings, mealItemLine } from './meals.js'

describe('meal formatting', () => {
  it('formats servings with fraction glyphs', () => {
    expect([1, 1.5, 0.5, 2.25, 0.75, 1.33].map(formatServings)).toEqual(['1', '1½', '½', '2¼', '¾', '1.33'])
  })

  it('writes a meal item line with the household serving, or names an unknown food', () => {
    const item = { consumableId: Id.of('00000000-0000-4000-8000-000000000031'), servings: 1.5 }
    expect(mealItemLine(item, { name: 'Banana', facts: { servingSize: { household: '1 medium' } } })).toBe('1½ × Banana (1 medium)')
    expect(mealItemLine(item, { name: 'Oats' })).toBe('1½ × Oats')
    expect(mealItemLine(item, undefined)).toBe('1½ × Unknown food')
  })
})
