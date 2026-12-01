import { describe, expect, it } from 'vitest'
import { Consumable } from './consumable.js'
import { MealTemplate } from './meal-template.js'
import { MEAL_TYPES } from './meal-item.js'
import { starterConsumables, starterMealTemplates } from './starter-meals.js'

describe('starter meal library', () => {
  it('is public, with stable unique ids and slugs, and round-trips', () => {
    const foods = starterConsumables()
    const meals = starterMealTemplates()
    for (const list of [foods, meals]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length)
      expect(new Set(list.map((x) => x.slug)).size).toBe(list.length)
    }
    expect(starterMealTemplates().map((m) => m.id)).toEqual(meals.map((m) => m.id))
    for (const f of foods) {
      const json = f.toJSON()
      expect(json['visibility']).toBe('public')
      expect(Consumable.fromJSON(json).toJSON()).toEqual(json)
      expect(f.facts.servingSize?.household, f.name).toBeDefined()
    }
    for (const m of meals) {
      const json = m.toJSON()
      expect(json['visibility']).toBe('public')
      expect(MealTemplate.fromJSON(json).toJSON()).toEqual(json)
    }
  })

  it('covers every meal type and only references starter foods', () => {
    const foodIds = new Set(starterConsumables().map((f) => f.id))
    const meals = starterMealTemplates()
    expect(new Set(meals.map((m) => m.mealType))).toEqual(new Set(MEAL_TYPES))
    for (const m of meals) for (const i of m.items) expect(foodIds.has(i.consumableId), m.name).toBe(true)
  })
})
