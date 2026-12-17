/**
 * Food database search (oyl-data) from the meal composer, against the six-food fixture DB both
 * e2e backends load (scripts/oyl-data-fixture.mjs). Copies land in the SHARED catalog and a
 * repeat pick reuses another test's copy, so assert on names and selections, never counts.
 * Totals are per (fresh) user, so those are exact.
 */
import { test, expect, primeRemoteSession, registerUser } from '../lib/fixtures'
import { API_URL, APP_URL } from '../lib/urls'
import { awaitOutboxDrained, deepText, foodRow, pickFood, searchFood } from './lib'

const totals = (page: import('@playwright/test').Page) => deepText(page.locator('oyl-nutrition [data-role="totals"]'))
const selected = (page: import('@playwright/test').Page, name: string) =>
  page.locator(`oyl-meal-form ui-select[name="${name}"] select`).evaluate((s) => (s as HTMLSelectElement).selectedOptions[0]?.textContent ?? '')

/**
 * The desktop and mobile runs copy the same food at about the same time. Copies have derived ids,
 * so the loser's consumable PUT is refused as someone else's row (404, settled by the outbox).
 */
const allowCopyRace = (hygiene: { allow: (re: RegExp) => void }) => {
  hygiene.allow(/Failed to load resource/)
  hygiene.allow(/\/consumables\/[0-9a-f-]{36}/)
}

test('a generic food: search, pick a portion, log it; totals persist', async ({ page, signIn, hygiene }) => {
  allowCopyRace(hygiene)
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
 * Each project copies its own product so this test sees a fresh copy ("Added …") on both. The
 * same-product race is covered by the two-person test at the end.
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

test('attribution: the search footer credits both sources; a copied OFF item says so in the catalog', async ({ page, signIn, hygiene }) => {
  allowCopyRace(hygiene)
  await signIn('/nutrition')
  await searchFood(page, 'pretzel')
  const footer = page.locator('oyl-food-search [data-role="food-attribution"]')
  await expect(footer).toContainText('Contains data from Open Food Facts (https://openfoodfacts.org), ODbL 1.0.')
  await expect(footer).toContainText('Source: USDA FoodData Central.')
  await expect(footer.locator('a')).toHaveAttribute('href', 'https://github.com/hynding/oyl-data/releases/tag/fixture')

  await pickFood(page, 'Pretzel sticks')
  await page.locator('oyl-nutrition details.all summary').click()
  const row = page.locator('oyl-nutrition ol.catalog li').filter({ hasText: 'Pretzel sticks — Winco Foods' })
  await expect(row.first()).toBeVisible()
  await expect(row.first().locator('.meta')).toContainText('Open Food Facts')
})

test('two people copying the same product at once converge on ONE copy, and both logs point at it', async ({ page, signIn, user, browser, request, hygiene }) => {
  // Copies have ids derived from the food, so the loser of the race PUTs ids that already
  // exist: its product converges on the UPC row (200) and its consumable PUT is refused as
  // someone else's (404, which the outbox settles). The other project's run of this test may
  // win the race against either page.
  allowCopyRace(hygiene)
  const other = await registerUser(request)
  const ctx = await browser.newContext()
  const pageB = await ctx.newPage()
  try {
    // Both catalogs are loaded before either copy exists, so neither can reuse the other's.
    await signIn('/nutrition')
    await primeRemoteSession(pageB, other)
    await pageB.goto(`${APP_URL}/nutrition`)
    await expect(pageB.locator('oyl-shell')).toBeVisible()

    for (const p of [page, pageB]) {
      await searchFood(p, 'lemonade')
      await expect(foodRow(p, 'Simply Lemonade')).toHaveCount(1)
    }
    for (const p of [page, pageB]) {
      await pickFood(p, 'Simply Lemonade')
      await expect.poll(() => selected(p, 'consumableProduct')).toBe('Simply Lemonade')
      await p.locator('oyl-meal-form ui-button[type="submit"] button').click()
      await expect.poll(() => totals(p)).toContain('120kcal')
      await awaitOutboxDrained(p)
    }

    const get = async (jwt: string, path: string) => {
      const res = await request.get(`${API_URL}/${path}`, { headers: { Authorization: `Bearer ${jwt}` } })
      return res.status() === 404 ? undefined : ((await res.json()) as { data: unknown }).data
    }
    const source = 'off:00000008770000'
    const consumables = ((await get(other.jwt, 'consumables')) as Array<Record<string, unknown>>).filter((c) => c['sourceId'] === source)
    const products = ((await get(other.jwt, 'consumable-products')) as Array<Record<string, unknown>>).filter((c) => c['sourceId'] === source)
    expect(consumables, 'one shared copy of the drink').toHaveLength(1)
    expect(products, 'one shared copy of the product').toHaveLength(1)
    expect(products[0]!['consumableId']).toBe(consumables[0]!['recordId'])

    // Each person's logged meal references rows that exist on the server.
    for (const u of [user, other]) {
      const meals = (await get(u.jwt, 'consumptions')) as Array<Record<string, unknown>>
      expect(meals).toHaveLength(1)
      expect(meals[0]!['consumableId']).toBe(consumables[0]!['recordId'])
      expect(meals[0]!['consumableProductId']).toBe(products[0]!['recordId'])
    }

    // After a reload the copy and its product are still selectable for B.
    await pageB.reload()
    const form = pageB.locator('oyl-meal-form')
    await form.locator('ui-select[name="consumable"] select').selectOption({ label: 'Simply Lemonade — Simply' })
    await expect.poll(() => selected(pageB, 'consumableProduct')).toBe('— no specific product —')
    await expect(form.locator('ui-select[name="consumableProduct"] option', { hasText: 'Simply Lemonade' })).toHaveCount(1)
  } finally {
    await ctx.close()
  }
})
