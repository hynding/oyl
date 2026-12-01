import { describe, expect, it } from 'vitest'
import { Id } from '../core/id.js'
import { mealConsumptions } from './eat-meal.js'

const oats = { id: Id.of('00000000-0000-4000-8000-000000000031'), facts: { calories: 150, protein: 5 } }
const gone = Id.of('00000000-0000-4000-8000-000000000099')

describe('mealConsumptions', () => {
  it('logs one consumption per known food with its servings and a facts snapshot', () => {
    const at = new Date('2026-06-02T08:00:00Z')
    const { consumptions, missing } = mealConsumptions(
      [{ consumableId: oats.id, servings: 1.5 }, { consumableId: gone, servings: 1 }],
      (id) => (id === oats.id ? oats : undefined), at,
    )
    expect(missing).toBe(1)
    expect(consumptions).toHaveLength(1)
    expect(consumptions[0]!.consumableId).toBe(oats.id)
    expect(consumptions[0]!.servings).toBe(1.5)
    expect(consumptions[0]!.nutrients.calories).toBe(150)
    expect(consumptions[0]!.occurredAt).toEqual(at)
  })
})
