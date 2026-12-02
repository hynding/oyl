/**
 * Food database search (oyl-data) from the meal composer, against the six-food fixture DB both
 * e2e backends load (scripts/oyl-data-fixture.mjs). Copies land in the SHARED catalog and a
 * repeat pick reuses another test's copy, so assert on names and selections, never counts.
 * Totals are per (fresh) user, so those are exact.
 */
import { test, expect } from '../lib/fixtures'
import { awaitOutboxDrained, deepText, foodRow, pickFood, searchFood } from './lib'

const totals = (page: import('@playwright/test').Page) => deepText(page.locator('oyl-nutrition [data-role="totals"]'))
const selected = (page: import('@playwright/test').Page, name: string) =>
  page.locator(`oyl-meal-form ui-select[name="${name}"] select`).evaluate((s) => (s as HTMLSelectElement).selectedOptions[0]?.textContent ?? '')

test('a generic food: search, pick a portion, log it; totals persist', async ({ page, signIn }) => {
  await signIn('/nutrition')
  await searchFood(page, 'bananas')
  await expect(foodRow(page, 'Bananas, raw')).toHaveCount(1)
  await expect.poll(() => deepText(foodRow(page, 'Bananas, raw'))).toContain('USDA')

  await pickFood(page, 'Bananas, raw', 'cup, sliced (150 g)')
  const form = page.locator('oyl-meal-form')
  await expect(form.locator('ui-segment[name="mode"]')).toHaveAttribute('value', 'catalog')
  await expect.poll(() => selected(page, 'consumable')).toBe('Bananas, raw (cup, sliced)')
  await expect(form.locator('[data-role="status"]')).toHaveText(/Added Bananas, raw \(cup, sliced\) — ready to log|Already in your catalog — selected/)

  await form.locator('ui-button[type="submit"] button').click()
  await expect(page.locator('oyl-meal-row').filter({ hasText: 'Bananas, raw (cup, sliced)' })).toHaveCount(1)
  await expect.poll(() => totals(page)).toContain('134kcal')

  await awaitOutboxDrained(page)
  await page.reload()
  await expect(page.locator('oyl-meal-row').filter({ hasText: 'Bananas, raw (cup, sliced)' })).toHaveCount(1)
  await expect.poll(() => totals(page)).toContain('134kcal')
})

/**
 * Each project copies its OWN product: two clients copying the same product at once both PUT it,
 * the server's UPC dedupe converges the second onto the first, and the loser's product drops out
 * of its catalog on the next refresh (its log is still right — the consumable carries the same
 * values). That race is a known limitation; the test must not depend on who wins it.
 */
const PRODUCTS = {
  desktop: { code: '051500241288', name: 'Creamy Peanut Butter', kcal: '90kcal' }, // label-stated per serving
  mobile: { code: '0051500255377', name: 'Extra Crunchy Peanut Butter', kcal: '196kcal' }, // 593.75 × 33 g / 100
} as const

test('a barcode finds the product; adding it preselects consumable and product; label values log', async ({ page, signIn }, testInfo) => {
  const p = PRODUCTS[testInfo.project.name as keyof typeof PRODUCTS]
  await signIn('/nutrition')
  await searchFood(page, p.code)
  const names = page.locator('oyl-food-search ol.food-results li .name')
  await expect(names).toHaveText([p.name])

  await pickFood(page, p.name)
  await expect.poll(() => selected(page, 'consumable')).toBe(`${p.name} — Jif`)
  await expect.poll(() => selected(page, 'consumableProduct')).toBe(p.name)

  await page.locator('oyl-meal-form ui-button[type="submit"] button').click()
  await expect.poll(() => totals(page)).toContain(p.kcal)
})

test('the product filter hides generic foods', async ({ page, signIn }) => {
  await signIn('/nutrition')
  await searchFood(page, 'bananas')
  await expect(foodRow(page, 'Bananas, raw')).toHaveCount(1)
  await page.locator('oyl-food-search ui-segment [data-value="product"]').click()
  await expect(foodRow(page, 'Bananas, raw')).toHaveCount(0)
  await expect(page.locator('oyl-food-search [data-role="food-empty"]')).toContainText('bananas')
})

test('attribution: the search footer credits both sources; a copied OFF item says so in the catalog', async ({ page, signIn }) => {
  await signIn('/nutrition')
  await searchFood(page, 'pretzel')
  const footer = page.locator('oyl-food-search [data-role="food-attribution"]')
  await expect(footer).toContainText('Contains data from Open Food Facts (https://openfoodfacts.org), ODbL 1.0.')
  await expect(footer).toContainText('Source: USDA FoodData Central.')
  await expect(footer.locator('a')).toHaveAttribute('href', 'https://github.com/hynding/oyl-data/releases/tag/fixture')

  await pickFood(page, 'Pretzel sticks')
  const row = page.locator('oyl-nutrition ol.catalog li').filter({ hasText: 'Pretzel sticks — Winco Foods' })
  await expect(row.first()).toBeVisible()
  await expect(row.first().locator('.meta')).toContainText('Open Food Facts')
})
