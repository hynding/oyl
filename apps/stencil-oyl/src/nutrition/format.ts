import { SEED_SOURCES, sourceLabel, sumNutrients, type Consumable, type Consumption, type Nutrients, type NutritionAmounts, type SeedFoodSummary, type Units } from '@oyl/all-of-oyl'
import { formatNutrients, formatClockTime, fromEntry, roundForDisplay, unitLabel } from '@oyl/all-of-oyl/format'

export type NutrientKey = keyof NutritionAmounts

/** The five nutrients the screens capture and total (key, form label). */
export const NUTRIENT_FIELDS: ReadonlyArray<readonly [NutrientKey, string]> = [
  ['calories', 'Calories'],
  ['protein', 'Protein (g)'],
  ['totalCarbohydrate', 'Carbs (g)'],
  ['totalFat', 'Fat (g)'],
  ['waterMl', 'Water (ml)'],
]

/** The totals tiles (key, unit caption). */
export const TILES: ReadonlyArray<readonly [NutrientKey, string]> = [
  ['calories', 'kcal'],
  ['protein', 'g protein'],
  ['totalCarbohydrate', 'g carbs'],
  ['totalFat', 'g fat'],
  ['waterMl', 'ml water'],
]

/** The form fields in the person's units: water is "Water (fl oz)" when imperial. */
export function nutrientFields(units?: Units): ReadonlyArray<readonly [NutrientKey, string]> {
  return NUTRIENT_FIELDS.map(([k, label]) => (k === 'waterMl' ? [k, `Water (${unitLabel('volume', units)})`] as const : [k, label] as const))
}

/** The totals tiles in the person's units: water is captioned "fl oz water" when imperial. */
export function tiles(units?: Units): ReadonlyArray<readonly [NutrientKey, string]> {
  return TILES.map(([k, caption]) => (k === 'waterMl' ? [k, `${unitLabel('volume', units)} water`] as const : [k, caption] as const))
}

/** A tile's number: rounded (water in the person's units), or an em dash when the day has none of it. */
export function tileValue(n: Nutrients, key: NutrientKey, units?: Units): string {
  const v = n[key]
  if (typeof v !== 'number') return '—'
  return key === 'waterMl' ? String(Math.round(roundForDisplay(v, 'volume', units))) : String(Math.round(v))
}

/**
 * Row meta for a logged consumption: per-serving nutrients, a scaled calorie total when
 * servings > 1 (omitted without calories), then the clock time — vanilla's rule.
 */
export function consumptionMeta(c: Consumption, units?: Units): string {
  const perServing = formatNutrients(c.nutrients, units)
  const scaledCalories = sumNutrients([c]).calories
  const total = c.servings > 1 && scaledCalories !== undefined ? `${Math.round(scaledCalories)} kcal total` : ''
  return [perServing, total, formatClockTime(c.occurredAt)].filter((s) => s !== '').join(' · ')
}

/** Catalog name → note → "Meal", with "×N" when servings ≠ 1. */
export function mealLabel(c: Consumption, namesById: ReadonlyMap<string, string>): string {
  const base = (c.consumableId !== undefined ? namesById.get(c.consumableId) : undefined) ?? c.note ?? 'Meal'
  return c.servings === 1 ? base : `${base} ×${c.servings}`
}

/**
 * Read the five nutrient `ui-field`s of a form's shadow root; blanks are omitted (vanilla's
 * rule). Water is typed in the person's units and stored in ml.
 */
export function readNutrients(root: { querySelector(sel: string): Element | null } | null | undefined, units?: Units): NutritionAmounts {
  const out: NutritionAmounts = {}
  for (const [key] of NUTRIENT_FIELDS) {
    const raw = ((root?.querySelector(`ui-field[name="${key}"]`) as (Element & { value?: string }) | null)?.value ?? '').trim()
    if (raw !== '') out[key] = key === 'waterMl' ? fromEntry(Number(raw), 'volume', units) : Number(raw)
  }
  return out
}

/** Quick-add water amounts in the person's units: [display amount, ml]. */
export function waterPresets(units?: Units): ReadonlyArray<readonly [number, number]> {
  return (units === 'imperial' ? [8, 16] : [250, 500]).map((n) => [n, fromEntry(n, 'volume', units)] as const)
}

/**
 * A food-search hit's meta line: brand, the macros per 100 g/ml as the source states them,
 * then the source ("Simply · 50 kcal · 13g C per 100 ml · Open Food Facts").
 */
export function foodResultMeta(f: SeedFoodSummary, units?: Units): string {
  const macros = formatNutrients({
    ...(f.per100.energy !== undefined ? { calories: f.per100.energy } : {}),
    ...(f.per100.protein !== undefined ? { protein: f.per100.protein } : {}),
    ...(f.per100.carbohydrate !== undefined ? { totalCarbohydrate: f.per100.carbohydrate } : {}),
    ...(f.per100.fat !== undefined ? { totalFat: f.per100.fat } : {}),
  }, units)
  const basis = `per 100 ${f.basis === '100ml' ? 'ml' : 'g'}`
  const source = f.source === 'off' || f.source === 'fdc' ? SEED_SOURCES[f.source].label : ''
  return [f.brand ?? '', macros === '' ? basis : `${macros} ${basis}`, source].filter((s) => s !== '').join(' · ')
}

/** A catalog row's meta: per-serving nutrients, plus "Open Food Facts"/"USDA" for a copied item. */
export function catalogMeta(c: Consumable, units?: Units): string {
  return [formatNutrients(c.facts, units), sourceLabel(c.sourceId) ?? ''].filter((s) => s !== '').join(' · ')
}
