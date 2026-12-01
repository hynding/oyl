import { describe, expect, it } from 'vitest'
import { Id } from '../core/id.js'
import { mealNutrients } from './meal-totals.js'

const a = Id.of('00000000-0000-4000-8000-000000000031')
const b = Id.of('00000000-0000-4000-8000-000000000034')
const gone = Id.of('00000000-0000-4000-8000-000000000099')
const facts = new Map([[a, { calories: 150, protein: 5 }], [b, { calories: 105, protein: 1.3, totalFat: 0.4 }]])

describe('mealNutrients', () => {
  it('sums facts × servings and counts unknown foods', () => {
    const { totals, missing } = mealNutrients(
      [{ consumableId: a, servings: 1.5 }, { consumableId: b, servings: 1 }, { consumableId: gone, servings: 1 }],
      (id) => { const f = facts.get(id); return f ? { facts: f } : undefined },
    )
    expect(totals).toEqual({ calories: 330, protein: 8.8, totalFat: 0.4 })
    expect(missing).toBe(1)
  })
})
