import { describe, expect, it } from 'vitest'
import { Consumable } from './consumable.js'
import { ConsumableProduct } from './consumable-product.js'
import { NAME_MAX } from '../core/slug.js'
import { nutrientDef } from './nutrient-registry.js'
import {
  SEED_NUTRIENTS,
  SEED_SOURCES,
  canonicalUpc,
  servingOptions,
  sourceLabel,
  toCatalogRecords,
  type SeedFood,
} from './seed-food.js'
import FIXTURE from './seed-food.fixtures.json' with { type: 'json' }

/** The D6 foods exactly as `/food-db/foods/:id` serves them (strapi-oyl's oyl-data-util test keeps this file in step). */
const FOODS = FIXTURE as unknown as Record<string, SeedFood>
const banana = FOODS['fdc:173944']!
const slider = FOODS['fdc:2706887']!
const jifCreamy = FOODS['off:00051500241288']!
const jifCrunchy = FOODS['off:00051500255377']!
const lemonade = FOODS['off:00000008770000']!
const pretzels = FOODS['off:00070552502000']!

const RELEASE = 'v2026.11.18'
/** uuid.uuid5(UUID('bd856114-e779-464c-9ecc-4339d689ff6a'), '<kind>|<sourceId>[|<amount>|<unit>]') in Python. */
const PINNED = { jifConsumable: '62213140-f656-59c0-b8b5-8c1015107cac', jifProduct: 'f8554110-6ae3-5acd-bab1-08435caf72ef', bananaCup: '6444d4a6-b001-5720-8a31-0e7c1a5550bb' }

describe('SEED_NUTRIENTS', () => {
  it('maps every D3 row onto a registry nutrient in its canonical unit (no conversion needed)', () => {
    expect(SEED_NUTRIENTS.map((n) => n.id)).toEqual([
      'energy', 'fat', 'fat_saturated', 'fat_trans', 'cholesterol', 'sodium', 'carbohydrate', 'fiber', 'sugars', 'sugars_added',
      'protein', 'vitamin_d', 'calcium', 'iron', 'potassium',
      'fat_monounsaturated', 'fat_polyunsaturated', 'vitamin_a', 'vitamin_c',
    ])
    for (const n of SEED_NUTRIENTS) expect(nutrientDef(n.slug)?.canonicalUnit, n.id).toBe(n.unit)
  })

  it('leaves water, caffeine and everything else unmapped', () => {
    const ids = SEED_NUTRIENTS.map((n) => n.id)
    for (const id of ['water', 'caffeine', 'alcohol', 'vitamin_e', 'vitamin_k', 'thiamin', 'sugar_alcohols']) expect(ids).not.toContain(id)
  })
})

describe('servingOptions', () => {
  it('a labelled product offers exactly its label serving', () => {
    expect(servingOptions(jifCreamy)).toEqual([
      { key: 'serving', label: '1 spoon (15 g)', amount: 15, unit: 'g', household: '1 spoon (15 g)', labelStated: true },
    ])
  })

  it('a 100 ml product serves in ml', () => {
    expect(servingOptions(lemonade)).toEqual([
      { key: 'serving', label: '8 fl oz (240 mL)', amount: 240, unit: 'ml', household: '8 fl oz (240 mL)', labelStated: true },
    ])
  })

  it('a product without a serving offers 100 g', () => {
    expect(servingOptions(pretzels)).toEqual([{ key: '100g', label: '100 g', amount: 100, unit: 'g', labelStated: false }])
  })

  it('a generic food offers each portion, then 100 g', () => {
    const opts = servingOptions(banana)
    expect(opts).toHaveLength(9)
    expect(opts[0]).toEqual({ key: 'portion:0', label: 'cup, mashed (225 g)', amount: 225, unit: 'g', household: 'cup, mashed', labelStated: false })
    expect(opts[1]).toEqual({ key: 'portion:1', label: 'cup, sliced (150 g)', amount: 150, unit: 'g', household: 'cup, sliced', labelStated: false })
    expect(opts[8]).toEqual({ key: '100g', label: '100 g', amount: 100, unit: 'g', labelStated: false })
  })

  it('an ml serving on a per-100 g basis is used only when the label states every value; otherwise 100 g', () => {
    const base = { ...pretzels, serving: { size: 250, unit: 'ml' as const, description: '1 cup (250 ml)' } }
    expect(servingOptions(base)).toEqual([{ key: '100g', label: '100 g', amount: 100, unit: 'g', labelStated: false }])

    const stated: SeedFood = {
      ...base,
      nutrients: Object.fromEntries(Object.entries(base.nutrients).map(([k, v]) => [k, { ...v, perServing: v.per100 * 2 }])),
    }
    expect(servingOptions(stated)[0]).toMatchObject({ key: 'serving', amount: 250, unit: 'ml', labelStated: true })
  })
})

describe('toCatalogRecords — products', () => {
  it('Jif creamy: label-stated per-serving values, a consumable and a linked product', () => {
    const { consumable, product } = toCatalogRecords(jifCreamy, 'serving', RELEASE)
    expect(consumable).toBeInstanceOf(Consumable)
    expect(consumable.name).toBe('Creamy Peanut Butter — Jif')
    expect(consumable.slug).toBe('creamy_peanut_butter_jif')
    expect(consumable.facts).toEqual({
      calories: 90, totalFat: 7, saturatedFat: 1, sodium: 55, totalCarbohydrate: 3, dietaryFiber: 2, totalSugars: 1, protein: 4, iron: 0.36,
      additional: [{ slug: 'vitamin-a', amount: 0 }],
      servingSize: { amount: 15, unit: 'g', household: '1 spoon (15 g)' },
    })
    expect(consumable.allergens).toEqual(['peanuts', 'soy'])
    expect(consumable.ingredients).toBeUndefined()
    expect(consumable.sourceId).toBe('off:00051500241288')
    expect(consumable.sourceRelease).toBe(RELEASE)

    expect(product).toBeInstanceOf(ConsumableProduct)
    expect(product).toMatchObject({
      consumableId: consumable.id,
      name: 'Creamy Peanut Butter',
      brand: 'Jif',
      upc: '051500241288',
      netWeight: { amount: 453.59, unit: 'g' },
      servingsPerContainer: 30.2,
      allergens: ['peanuts', 'soy'],
      sourceId: 'off:00051500241288',
      sourceRelease: RELEASE,
    })
    expect(product!.facts).toEqual(consumable.facts)
  })

  it('Jif crunchy: no per-serving values, so per100 × 33/100, rounded to 2 decimals', () => {
    const { consumable } = toCatalogRecords(jifCrunchy, 'serving', RELEASE)
    expect(consumable.facts).toMatchObject({
      calories: 195.94, protein: 7, totalFat: 16, sodium: 110, addedSugars: 2, servingSize: { amount: 33, unit: 'g', household: '1 serving (33 g)' },
    })
    expect(consumable.facts.additional).toEqual([
      { slug: 'monounsaturated-fat', amount: 10.78 },
      { slug: 'polyunsaturated-fat', amount: 1.65 },
      { slug: 'vitamin-a', amount: 0 },
      { slug: 'vitamin-c', amount: 0.19 },
    ])
  })

  it('Simply Lemonade: 240 ml, no net weight', () => {
    const { consumable, product } = toCatalogRecords(lemonade, 'serving', RELEASE)
    expect(consumable.facts).toEqual({
      calories: 120, sodium: 15.24, totalCarbohydrate: 30, totalSugars: 28, protein: 0,
      servingSize: { amount: 240, unit: 'ml', household: '8 fl oz (240 mL)' },
    })
    expect(consumable.allergens).toBeUndefined()
    expect(product!.upc).toBe('000008770000')
    expect(product!.netWeight).toBeUndefined()
    expect(product!.servingsPerContainer).toBeUndefined()
  })

  it('pretzels: 100 g, and servingsPerContainer only travels with the label serving', () => {
    const { consumable, product } = toCatalogRecords(pretzels, '100g', RELEASE)
    expect(consumable.facts).toEqual({
      calories: 392.86, totalFat: 3.57, saturatedFat: 0, sodium: 1357.14, totalCarbohydrate: 78.57, totalSugars: 3.57, protein: 10.71,
      servingSize: { amount: 100, unit: 'g' },
    })
    expect(product!.servingsPerContainer).toBeUndefined()
  })
})

describe('toCatalogRecords — generic foods', () => {
  it('the first portion keeps the plain name and yields a consumable only', () => {
    const res = toCatalogRecords(banana, 'portion:0', RELEASE)
    expect(res.product).toBeUndefined()
    expect(res.consumable.name).toBe('Bananas, raw')
    expect(res.consumable.facts.servingSize).toEqual({ amount: 225, unit: 'g', household: 'cup, mashed' })
    expect(res.consumable.facts.calories).toBe(200.25)
  })

  it('another portion scales by grams/100 and names the household measure', () => {
    const { consumable } = toCatalogRecords(banana, 'portion:1', RELEASE)
    expect(consumable.name).toBe('Bananas, raw (cup, sliced)')
    expect(consumable.slug).toBe('bananas_raw_cup_sliced')
    expect(consumable.facts).toEqual({
      calories: 133.5, totalFat: 0.5, saturatedFat: 0.17, transFat: 0, cholesterol: 0, sodium: 1.5,
      totalCarbohydrate: 34.26, dietaryFiber: 3.9, totalSugars: 18.35, protein: 1.64,
      vitaminD: 0, calcium: 7.5, iron: 0.39, potassium: 537,
      additional: [
        { slug: 'monounsaturated-fat', amount: 0.05 },
        { slug: 'polyunsaturated-fat', amount: 0.11 },
        { slug: 'vitamin-a', amount: 4.5 },
        { slug: 'vitamin-c', amount: 13.05 },
      ],
      servingSize: { amount: 150, unit: 'g', household: 'cup, sliced' },
    })
    expect(consumable.allergens).toBeUndefined()
    expect(consumable.sourceId).toBe('fdc:173944')
  })

  it('the 100 g option is named by its label', () => {
    expect(toCatalogRecords(banana, '100g', RELEASE).consumable.name).toBe('Bananas, raw (100 g)')
  })

  it('release is optional', () => {
    expect(toCatalogRecords(slider, 'portion:0').consumable.sourceRelease).toBeUndefined()
  })

  it('an unknown serving key throws', () => {
    expect(() => toCatalogRecords(banana, 'portion:99', RELEASE)).toThrow(/serving/)
    expect(() => toCatalogRecords(jifCreamy, '100g', RELEASE)).toThrow(/serving/)
  })
})

describe('toCatalogRecords — every fixture food and serving is a valid record', () => {
  for (const food of Object.values(FOODS)) {
    it(food.id, () => {
      for (const opt of servingOptions(food)) {
        const { consumable, product } = toCatalogRecords(food, opt.key, RELEASE)
        expect(() => Consumable.fromJSON(consumable.toJSON())).not.toThrow()
        if (product) expect(() => ConsumableProduct.fromJSON(product.toJSON())).not.toThrow()
        expect(product === undefined).toBe(food.kind === 'generic')
      }
    })
  }
})

describe('long names', () => {
  it('stay within NAME_MAX, keeping the household suffix', () => {
    const long: SeedFood = { ...banana, name: 'X'.repeat(200) }
    const { consumable } = toCatalogRecords(long, 'portion:1', RELEASE)
    expect(consumable.name.length).toBeLessThanOrEqual(NAME_MAX)
    expect(consumable.name.endsWith('… (cup, sliced)')).toBe(true)
    expect(consumable.slug!.length).toBeLessThanOrEqual(NAME_MAX)

    const product = toCatalogRecords({ ...jifCreamy, name: 'Y'.repeat(200) }, 'serving', RELEASE)
    expect(product.consumable.name.length).toBeLessThanOrEqual(NAME_MAX)
    expect(product.consumable.name.endsWith('… — Jif')).toBe(true)
    expect(product.product!.name.length).toBeLessThanOrEqual(NAME_MAX)
  })
})

describe('canonicalUpc', () => {
  it('strips GTIN-14 padding back to a 12-digit UPC-A', () => {
    expect(canonicalUpc('00051500241288')).toBe('051500241288')
    expect(canonicalUpc('0051500241288')).toBe('051500241288')
    expect(canonicalUpc('051500241288')).toBe('051500241288')
  })

  it('keeps longer codes (EAN-13) whole', () => {
    expect(canonicalUpc('03017620422003')).toBe('3017620422003')
  })
})

describe('sources', () => {
  it('labels a sourceId by its prefix', () => {
    expect(sourceLabel('off:00051500241288')).toBe('Open Food Facts')
    expect(sourceLabel('fdc:173944')).toBe('USDA')
    expect(sourceLabel('manual:x')).toBeUndefined()
    expect(sourceLabel(undefined)).toBeUndefined()
  })

  it('carries the attribution texts from oyl-data LICENSE-DATA.md', () => {
    expect(SEED_SOURCES.off).toEqual({
      label: 'Open Food Facts',
      text: 'Contains data from Open Food Facts (https://openfoodfacts.org), ODbL 1.0.',
      url: 'https://opendatacommons.org/licenses/odbl/1-0/',
    })
    expect(SEED_SOURCES.fdc).toEqual({ label: 'USDA', text: 'Source: USDA FoodData Central.', url: 'https://fdc.nal.usda.gov' })
  })
})

describe('toCatalogRecords — deterministic ids (concurrent copies converge)', () => {
  it('the same food and serving always yields the same ids, wherever it is copied', () => {
    const a = toCatalogRecords(jifCreamy, 'serving', RELEASE)
    const b = toCatalogRecords(jifCreamy, 'serving', 'v2099.01.01') // a later release: still the same copy
    expect(b.consumable.id).toBe(a.consumable.id)
    expect(b.product!.id).toBe(a.product!.id)
    expect(a.product!.consumableId).toBe(a.consumable.id)
    expect(a.product!.id).not.toBe(a.consumable.id)
  })

  it('a different serving of a generic food is a different copy; different foods never share ids', () => {
    const cup = toCatalogRecords(banana, 'portion:1', RELEASE).consumable.id
    expect(toCatalogRecords(banana, 'portion:1').consumable.id).toBe(cup)
    expect(toCatalogRecords(banana, 'portion:2').consumable.id).not.toBe(cup)
    expect(toCatalogRecords(banana, '100g').consumable.id).not.toBe(cup)
    // One id per distinct (food, amount, unit) — the same rule copyToCatalog's reuse applies.
    const byKey = new Map<string, string>()
    for (const f of Object.values(FOODS)) {
      for (const o of servingOptions(f)) {
        const r = toCatalogRecords(f, o.key)
        byKey.set(`consumable|${f.id}|${o.amount}|${o.unit}`, r.consumable.id)
        if (r.product) byKey.set(`product|${f.id}`, r.product.id)
      }
    }
    expect(new Set(byKey.values()).size).toBe(byKey.size)
    // The slider's two 60 g portions ("1 miniature", "Quantity not specified") are one copy.
    expect(toCatalogRecords(slider, 'portion:1').consumable.id).toBe(toCatalogRecords(slider, 'portion:0').consumable.id)
  })

  it('ids are pinned: changing the derivation would split every existing copy from its re-copies', () => {
    expect(toCatalogRecords(jifCreamy, 'serving').consumable.id).toBe(PINNED.jifConsumable)
    expect(toCatalogRecords(jifCreamy, 'serving').product!.id).toBe(PINNED.jifProduct)
    expect(toCatalogRecords(banana, 'portion:1').consumable.id).toBe(PINNED.bananaCup)
  })
})

