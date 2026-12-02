import { describe, expect, it } from 'vitest'
import { Consumable, Consumption, type SeedFoodSummary } from '@oyl/all-of-oyl'
import { formatClockTime } from '@oyl/all-of-oyl/format'
import { catalogMeta, foodResultMeta, consumptionMeta, mealLabel, nutrientFields, readNutrients, tileValue, tiles, waterPresets, TILES, NUTRIENT_FIELDS } from './format.js'

const at = new Date('2026-10-08T08:10:00')

describe('consumptionMeta', () => {
  it('per-serving nutrients, then the time', () => {
    const c = new Consumption({ occurredAt: at, nutrients: { calories: 150, protein: 5 } })
    expect(consumptionMeta(c)).toBe(`150 kcal · 5g P · ${formatClockTime(at)}`)
  })
  it('adds the scaled calorie total when servings > 1', () => {
    const c = new Consumption({ occurredAt: at, nutrients: { calories: 150 }, servings: 2 })
    expect(consumptionMeta(c)).toBe(`150 kcal · 300 kcal total · ${formatClockTime(at)}`)
  })
  it('no total without calories', () => {
    const c = new Consumption({ occurredAt: at, nutrients: { protein: 5 }, servings: 3 })
    expect(consumptionMeta(c)).toBe(`5g P · ${formatClockTime(at)}`)
  })
})

describe('mealLabel', () => {
  const byId = new Map([['c1', 'Oatmeal']])
  it('prefers the catalog name, then the note, then "Meal"; appends ×N', () => {
    expect(mealLabel(new Consumption({ occurredAt: at, consumableId: 'c1' as never, nutrients: {} }), byId)).toBe('Oatmeal')
    expect(mealLabel(new Consumption({ occurredAt: at, note: 'Stir-fry', nutrients: {} }), byId)).toBe('Stir-fry')
    expect(mealLabel(new Consumption({ occurredAt: at, nutrients: {} }), byId)).toBe('Meal')
    expect(mealLabel(new Consumption({ occurredAt: at, consumableId: 'c1' as never, nutrients: {}, servings: 2 }), byId)).toBe('Oatmeal ×2')
  })
})

describe('tiles', () => {
  it('five tiles in order', () => {
    expect(TILES.map(([k]) => k)).toEqual(['calories', 'protein', 'totalCarbohydrate', 'totalFat', 'waterMl'])
    expect(NUTRIENT_FIELDS.map(([k]) => k)).toEqual(['calories', 'protein', 'totalCarbohydrate', 'totalFat', 'waterMl'])
  })
  it('tileValue rounds and dashes', () => {
    expect(tileValue({ calories: 1239.6 }, 'calories')).toBe('1240')
    expect(tileValue({}, 'protein')).toBe('—')
  })
})

describe('units', () => {
  it('imperial relabels water fields and tiles, and converts water both ways', () => {
    expect(nutrientFields('imperial').at(-1)).toEqual(['waterMl', 'Water (fl oz)'])
    expect(nutrientFields('metric').at(-1)).toEqual(['waterMl', 'Water (ml)'])
    expect(tiles('imperial').at(-1)).toEqual(['waterMl', 'fl oz water'])
    expect(tileValue({ waterMl: 946.35 }, 'waterMl', 'imperial')).toBe('32')
    expect(tileValue({ waterMl: 946.35 }, 'waterMl', 'metric')).toBe('946')
    const root = { querySelector: (sel: string) => (sel.includes('waterMl') ? ({ value: '8' } as unknown as Element) : null) }
    expect(readNutrients(root, 'imperial').waterMl).toBeCloseTo(236.59, 2)
    expect(readNutrients(root, 'metric').waterMl).toBe(8)
  })

  it('water presets are 250/500 ml or 8/16 fl oz', () => {
    expect(waterPresets('metric')).toEqual([[250, 250], [500, 500]])
    expect(waterPresets('imperial').map(([d, ml]) => [d, Math.round(ml)])).toEqual([[8, 237], [16, 473]])
  })

  it('meal meta shows water in the person\'s units', () => {
    const c = new Consumption({ occurredAt: at, nutrients: { waterMl: 236.5882365 }, note: 'Water' })
    expect(consumptionMeta(c, 'imperial')).toBe(`8 fl oz · ${formatClockTime(at)}`)
  })
})

describe('foodResultMeta', () => {
  const banana: SeedFoodSummary = {
    id: 'fdc:173944', kind: 'generic', name: 'Bananas, raw', basis: '100g',
    per100: { energy: 89, protein: 1.09, carbohydrate: 22.84, fat: 0.33 }, source: 'fdc',
  }
  it('macros per 100 of the basis, then the source', () => {
    expect(foodResultMeta(banana)).toBe('89 kcal · 1g P · 23g C · 0g F per 100 g · USDA')
  })
  it('leads with the brand; ml basis; missing macros are skipped', () => {
    const lemonade: SeedFoodSummary = {
      id: 'off:00000008770000', kind: 'product', name: 'Simply Lemonade', brand: 'Simply', basis: '100ml',
      per100: { energy: 50, carbohydrate: 12.5 }, source: 'off',
    }
    expect(foodResultMeta(lemonade, 'imperial')).toBe('Simply · 50 kcal · 13g C per 100 ml · Open Food Facts')
  })
  it('no nutrients at all: just the basis', () => {
    expect(foodResultMeta({ ...banana, per100: {} })).toBe('per 100 g · USDA')
  })
})

describe('catalogMeta', () => {
  it('nutrients, plus the source label for a copied item', () => {
    const copy = new Consumable({ name: 'PB', facts: { calories: 90, protein: 4 }, sourceId: 'off:00051500241288' })
    expect(catalogMeta(copy)).toBe('90 kcal · 4g P · Open Food Facts')
    const usda = new Consumable({ name: 'B', facts: { calories: 89 }, sourceId: 'fdc:173944' })
    expect(catalogMeta(usda)).toBe('89 kcal · USDA')
  })
  it('hand-added items have no suffix', () => {
    expect(catalogMeta(new Consumable({ name: 'Oats', facts: { calories: 150 } }))).toBe('150 kcal')
    expect(catalogMeta(new Consumable({ name: 'Empty', facts: {} }))).toBe('')
  })
})
