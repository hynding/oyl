import { describe, expect, it } from 'vitest'
import { PlannedMeal } from './planned-meal.js'
import { DayKey } from '../core/day-key.js'
import { Id } from '../core/id.js'
import { DomainError } from '../core/domain-error.js'

const day = (s: string) => DayKey.of(s)
const consumableId = Id.of('00000000-0000-4000-8000-000000000031')

describe('PlannedMeal', () => {
  it('is a plan due on its day, referencing a consumable with servings', () => {
    const meal = new PlannedMeal({ title: 'Oatmeal breakfast', day: day('2026-06-02'), consumable: { id: consumableId }, servings: 1.5 })
    expect(meal.kind).toBe('planned-meal')
    expect(meal.due?.value).toBe('2026-06-02')
    expect(meal.day.value).toBe('2026-06-02')
    expect(meal.consumableId).toBe(consumableId)
    expect(meal.servings).toBe(1.5)
  })

  it('defaults servings to 1 and validates', () => {
    expect(new PlannedMeal({ title: 'Oatmeal', day: day('2026-06-02'), consumable: { id: consumableId } }).servings).toBe(1)
    for (const servings of [0, -1, NaN]) {
      let caught: unknown
      try {
        new PlannedMeal({ title: 'Oatmeal', day: day('2026-06-02'), consumable: { id: consumableId }, servings })
      } catch (e) {
        caught = e
      }
      expect((caught as DomainError)?.code).toBe('INVALID_QUANTITY')
    }
  })

  it('rejects conflicting consumable provenance', () => {
    let caught: unknown
    try {
      new PlannedMeal({ title: 'Oatmeal', day: day('2026-06-02'), consumable: { id: consumableId }, consumableId: Id.of('00000000-0000-4000-8000-000000000099') })
    } catch (e) {
      caught = e
    }
    expect((caught as DomainError)?.code).toBe('INVALID_ID')
  })

  it('round-trips JSON and can be fulfilled by a consumption', () => {
    const meal = new PlannedMeal({ id: Id.of('00000000-0000-4000-8000-000000001007'), title: 'Oatmeal breakfast', day: day('2026-06-02'), consumable: { id: consumableId } })
    meal.complete(day('2026-06-02'), Id.of('00000000-0000-4000-8000-000000000101'))
    const revived = PlannedMeal.fromJSON({ ...meal.toJSON(), futureField: 11 })
    expect(revived.status).toBe('done')
    expect(revived.consumableId).toBe(consumableId)
    expect(revived.fulfilledBy).toEqual(meal.fulfilledBy)
    expect((revived.toJSON() as Record<string, unknown>)['futureField']).toBe(11)
    expect(PlannedMeal.fromJSON(revived.toJSON()).toJSON()).toEqual(revived.toJSON())
  })

  it('throws MALFORMED_JSON on bad shapes', () => {
    for (const shape of [
      { kind: 'planned-meal', id: '00000000-0000-4000-8000-000000001007', title: 'x', status: 'open' }, // no due/consumableId/servings
      { kind: 'planned-meal', id: '00000000-0000-4000-8000-000000001007', title: 'x', status: 'open', due: '2026-06-02', servings: 1, consumableId: 'nope' },
    ]) {
      let caught: unknown
      try {
        PlannedMeal.fromJSON(shape)
      } catch (e) {
        caught = e
      }
      expect((caught as DomainError)?.code).toBe('MALFORMED_JSON')
    }
  })

  it('holds a multi-food meal with its type and template in details, and round-trips', () => {
    const other = Id.of('00000000-0000-4000-8000-000000000034')
    const templateId = Id.of('00000000-0000-4000-8000-000000000077')
    const meal = new PlannedMeal({ title: 'Breakfast', day: day('2026-06-02'), items: [{ consumableId, servings: 1 }, { consumableId: other, servings: 0.5 }], mealType: 'breakfast', templateId })
    expect(meal.consumableId).toBe(consumableId)
    expect(meal.servings).toBe(1)
    const json = meal.toJSON()
    expect(json['details']).toEqual({ items: [{ consumableId, servings: 1 }, { consumableId: other, servings: 0.5 }], mealType: 'breakfast', templateId })
    const back = PlannedMeal.fromJSON(json)
    expect(back.items).toEqual(meal.items)
    expect(back.mealType).toBe('breakfast')
    expect(back.templateId).toBe(templateId)
    expect(back.toJSON()).toEqual(json)
  })

  it('keeps a simple meal column-only, and reads one without details as a single item', () => {
    const meal = new PlannedMeal({ title: 'Oats', day: day('2026-06-02'), consumableId, servings: 2 })
    expect('details' in meal.toJSON()).toBe(false)
    expect(PlannedMeal.fromJSON(meal.toJSON()).items).toEqual([{ consumableId, servings: 2 }])
  })

  it('rejects an empty item list and malformed details', () => {
    const code = (fn: () => unknown) => { try { fn(); return undefined } catch (e) { return (e as DomainError).code } }
    expect(code(() => new PlannedMeal({ title: 'x', day: day('2026-06-02'), items: [] }))).toBe('INVALID_QUANTITY')
    const json = new PlannedMeal({ title: 'x', day: day('2026-06-02'), consumableId }).toJSON()
    expect(code(() => PlannedMeal.fromJSON({ ...json, details: 'x' }))).toBe('MALFORMED_JSON')
    expect(code(() => PlannedMeal.fromJSON({ ...json, details: { items: 'x' } }))).toBe('MALFORMED_JSON')
    expect(code(() => PlannedMeal.fromJSON({ ...json, details: { mealType: 'brunch' } }))).toBe('MALFORMED_JSON')
  })
})
