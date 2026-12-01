import { describe, expect, it } from 'vitest'
import { Id } from '../core/id.js'
import { DomainError } from '../core/domain-error.js'
import { MealTemplate } from './meal-template.js'

const items = [{ consumableId: Id.of('00000000-0000-4000-8000-000000000031'), servings: 1 }, { consumableId: Id.of('00000000-0000-4000-8000-000000000034'), servings: 0.5 }]
const code = (fn: () => unknown) => { try { fn(); return undefined } catch (e) { return (e as DomainError).code } }

describe('MealTemplate', () => {
  it('round-trips through JSON, preserving unknown fields like visibility', () => {
    const t = new MealTemplate({ name: ' Oats and bowl ', slug: 'oats_bowl', mealType: 'breakfast', items, notes: 'warm' })
    expect(t.name).toBe('Oats and bowl')
    const back = MealTemplate.fromJSON({ ...t.toJSON(), visibility: 'public' })
    expect(back.toJSON()).toEqual({ ...t.toJSON(), visibility: 'public' })
    expect(back.items[1]!.servings).toBe(0.5)
  })

  it('drops blank notes', () => {
    expect('notes' in new MealTemplate({ name: 'x', slug: 'x', mealType: 'snack', items, notes: ' ' }).toJSON()).toBe(false)
  })

  it('rejects an empty or nameless template, an unknown meal type and malformed shapes', () => {
    expect(code(() => new MealTemplate({ name: 'x', slug: 'x', mealType: 'lunch', items: [] }))).toBe('INVALID_QUANTITY')
    expect(code(() => new MealTemplate({ name: ' ', slug: 'x', mealType: 'lunch', items }))).toBe('INVALID_QUANTITY')
    expect(code(() => new MealTemplate({ name: 'x', slug: 'x', mealType: 'brunch' as never, items }))).toBe('MALFORMED_JSON')
    expect(code(() => MealTemplate.fromJSON({ id: 'nope', name: 'x', slug: 'x', mealType: 'lunch', items }))).toBe('MALFORMED_JSON')
    expect(code(() => MealTemplate.fromJSON({ id: '00000000-0000-4000-8000-000000000001', name: 'x', slug: 'x', mealType: 'lunch', items: [{ servings: 1 }] }))).toBe('MALFORMED_JSON')
  })
})
