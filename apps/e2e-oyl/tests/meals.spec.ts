/**
 * Meal library on the Nutrition screen: an admin publishes the starter libraries from
 * Status (idempotent — fixed ids; foods only when missing), then plans a library breakfast
 * with adjusted servings, eats it ("Ate this" logs every food and completes the plan), and
 * keeps an adjusted plate as a private meal. Everything survives a reload. The library is
 * shared, so assertions pick meals and foods by name.
 */
import { test, expect, registerUser } from '../lib/fixtures'
import { API_URL } from '../lib/urls'
import type { Page } from '@playwright/test'
import { awaitOutboxDrained, deepText, publishLibrary } from './lib'

test.use({ admin: true })

const planner = (page: Page) => page.locator('oyl-meal-planner')
const editor = (page: Page) => planner(page).locator('oyl-meal-items-editor')
const act = (page: Page, name: string) => planner(page).locator(`ui-button[data-act="${name}"] button`)
const plannedRows = (page: Page) => page.locator('oyl-nutrition [data-role="planned-meals"] oyl-item-row')
const totals = (page: Page) => deepText(page.locator('oyl-nutrition [data-role="totals"]'))


async function pickTemplate(page: Page, label: string) {
  await planner(page).locator('ui-select[name="template"] select').selectOption({ label })
}

test('plan a library breakfast with adjusted servings, eat it, and it all persists', async ({ page, signIn, hygiene }) => {
  await signIn('/status')
  await publishLibrary(page, hygiene)
  await page.goto('/nutrition')
  await pickTemplate(page, 'Oatmeal with banana')
  await expect(editor(page).locator('[data-role="item"]')).toHaveCount(2)
  await expect.poll(() => deepText(editor(page).locator('[data-role="item"]').first())).toContain('Rolled oats')
  await expect.poll(() => deepText(planner(page).locator('[data-role="meal-totals"]'))).toContain('255 kcal')

  // Oats 1 → 1½ servings: 225 + 105 kcal.
  await editor(page).locator('button[data-act="more"][data-index="0"]').click()
  await expect(editor(page).locator('output').first()).toHaveText('1½')
  await expect.poll(() => deepText(planner(page).locator('[data-role="meal-totals"]'))).toContain('330 kcal')
  await act(page, 'plan-meal').click()

  await expect(plannedRows(page)).toHaveCount(1)
  await expect.poll(() => deepText(plannedRows(page))).toContain('Breakfast: Oatmeal with banana')
  await expect.poll(() => deepText(plannedRows(page))).toContain('1½ × Rolled oats (½ cup dry)')
  await expect.poll(() => deepText(page.locator('oyl-nutrition [data-role="planned-summary"]'))).toContain('Planned 330 kcal')

  await plannedRows(page).locator('button[data-act="ate"]').click()
  await expect.poll(() => deepText(plannedRows(page))).toContain('Eaten')
  await expect.poll(() => totals(page)).toContain('330kcal')
  await expect(page.locator('oyl-meal-row')).toHaveCount(2)

  await awaitOutboxDrained(page)
  await page.reload()
  await expect(plannedRows(page)).toHaveCount(1)
  await expect.poll(() => deepText(plannedRows(page))).toContain('Eaten')
  await expect(page.locator('oyl-meal-row')).toHaveCount(2)
  await expect.poll(() => totals(page)).toContain('330kcal')

  // A planned meal is a plan: the Planner agenda lists it too.
  await page.goto('/planner')
  await expect.poll(() => deepText(page.locator('oyl-planner'))).toContain('Oatmeal with banana')
})

test('save an adjusted plate as my own meal, find it after a reload, then delete it', async ({ page, signIn, hygiene }) => {
  await signIn('/status')
  await publishLibrary(page, hygiene)
  await page.goto('/nutrition')
  await planner(page).locator('ui-select[name="mealType"] select').selectOption({ label: 'Snack' })
  await pickTemplate(page, 'Almonds')
  await expect(editor(page).locator('[data-role="item"]')).toHaveCount(1)
  await editor(page).locator('select[data-act="add"]').selectOption({ label: 'Apple' })
  await expect(editor(page).locator('[data-role="item"]')).toHaveCount(2)
  const name = `My snack ${Date.now().toString(36)}`
  await planner(page).locator('summary').click()
  await planner(page).locator('ui-field[name="myName"] input').fill(name)
  await act(page, 'save-meal').click()
  await expect(planner(page).locator('ui-select[name="template"] select option', { hasText: `${name} (mine)` })).toHaveCount(1)

  await awaitOutboxDrained(page)
  await page.reload()
  await planner(page).locator('ui-select[name="mealType"] select').selectOption({ label: 'Snack' })
  await pickTemplate(page, `${name} (mine)`)
  await expect(editor(page).locator('[data-role="item"]')).toHaveCount(2)
  await planner(page).locator('summary').click()
  await act(page, 'delete-meal').click()
  await act(page, 'confirm-delete-meal').click()
  await expect(planner(page).locator('ui-select[name="template"] select option', { hasText: name })).toHaveCount(0)
  await awaitOutboxDrained(page)
  await page.reload()
  await planner(page).locator('ui-select[name="mealType"] select').selectOption({ label: 'Snack' })
  await expect(planner(page).locator('ui-select[name="template"] select option', { hasText: 'Almonds' })).toHaveCount(1)
  await expect(planner(page).locator('ui-select[name="template"] select option', { hasText: name })).toHaveCount(0)
})

test('the meal library is admin-managed: another person cannot change or delete it, only 404s (both backends)', async ({ request }) => {
  const admin = await registerUser(request, { admin: true })
  const someone = await registerUser(request)
  const as = (u: { jwt: string }) => ({ Authorization: `Bearer ${u.jwt}` })
  const id = crypto.randomUUID()
  const meal = { recordId: id, name: 'Library meal', slug: 'library_meal', mealType: 'lunch', items: [{ consumableId: '5a17f000-0000-4000-8000-000000000008', servings: 1 }], notes: 'Kept', visibility: 'public' }
  expect((await request.put(`${API_URL}/meal-templates/${id}`, { headers: as(admin), data: { data: meal } })).ok()).toBe(true)

  expect((await request.put(`${API_URL}/meal-templates/${id}`, { headers: as(someone), data: { data: { ...meal, name: 'Hijacked' } } })).status()).toBe(404)
  expect((await request.delete(`${API_URL}/meal-templates/${id}`, { headers: as(someone) })).status()).toBe(404)
  const row = ((await (await request.get(`${API_URL}/meal-templates/${id}`, { headers: as(someone) })).json()) as { data: Record<string, unknown> }).data
  expect(row).toMatchObject({ name: 'Library meal', visibility: 'public', mealType: 'lunch', notes: 'Kept' })

  // Anyone else's "public" meal is stored private; a PUT without notes clears them.
  const mine = crypto.randomUUID()
  expect((await request.put(`${API_URL}/meal-templates/${mine}`, { headers: as(someone), data: { data: { ...meal, recordId: mine } } })).ok()).toBe(true)
  const { notes: _drop, ...noNotes } = meal
  expect((await request.put(`${API_URL}/meal-templates/${mine}`, { headers: as(someone), data: { data: { ...noNotes, recordId: mine } } })).ok()).toBe(true)
  const back = ((await (await request.get(`${API_URL}/meal-templates/${mine}`, { headers: as(someone) })).json()) as { data: Record<string, unknown> }).data
  expect(back['visibility']).toBe('private')
  expect(back['notes'] ?? null).toBeNull()
})

test('a public food is only its creator’s to change or delete: others get 404, never a 403 that signs them out (both backends)', async ({ request }) => {
  const creator = await registerUser(request)
  const someone = await registerUser(request)
  const as = (u: { jwt: string }) => ({ Authorization: `Bearer ${u.jwt}` })
  const id = crypto.randomUUID()
  const food = { recordId: id, name: 'Shared food', slug: 'shared_food', facts: { calories: 100 }, visibility: 'public' }
  expect((await request.put(`${API_URL}/consumables/${id}`, { headers: as(creator), data: { data: food } })).ok()).toBe(true)
  expect((await request.put(`${API_URL}/consumables/${id}`, { headers: as(someone), data: { data: { ...food, name: 'Hijacked' } } })).status()).toBe(404)
  expect((await request.delete(`${API_URL}/consumables/${id}`, { headers: as(someone) })).status()).toBe(404)
  const row = ((await (await request.get(`${API_URL}/consumables/${id}`, { headers: as(someone) })).json()) as { data: Record<string, unknown> }).data
  expect(row['name']).toBe('Shared food')
})

test('a food saved without a visibility (as the app sends it) is public; an update without one keeps it as it was (both backends)', async ({ request }) => {
  const creator = await registerUser(request)
  const someone = await registerUser(request)
  const as = (u: { jwt: string }) => ({ Authorization: `Bearer ${u.jwt}` })
  const read = async (id: string, u: { jwt: string }) => {
    const res = await request.get(`${API_URL}/consumables/${id}`, { headers: as(u) })
    return res.status() === 404 ? undefined : ((await res.json()) as { data: Record<string, unknown> }).data
  }

  // The Consumable codec carries no visibility: the backend default must apply (Strapi's schema default is public).
  const id = crypto.randomUUID()
  const food = { name: 'Default-visibility food', slug: 'default_visibility_food', facts: { calories: 50 } }
  expect((await request.put(`${API_URL}/consumables/${id}`, { headers: as(creator), data: { data: food } })).ok()).toBe(true)
  expect((await read(id, someone))?.['visibility']).toBe('public')
  const posted = crypto.randomUUID()
  expect((await request.post(`${API_URL}/consumables`, { headers: as(creator), data: { data: { ...food, recordId: posted } } })).ok()).toBe(true)
  expect((await read(posted, someone))?.['visibility']).toBe('public')

  // A food made private stays private through a later PUT that omits visibility.
  const hidden = crypto.randomUUID()
  expect((await request.put(`${API_URL}/consumables/${hidden}`, { headers: as(creator), data: { data: { ...food, visibility: 'private' } } })).ok()).toBe(true)
  expect((await request.put(`${API_URL}/consumables/${hidden}`, { headers: as(creator), data: { data: { ...food, name: 'Renamed' } } })).ok()).toBe(true)
  expect((await read(hidden, creator))?.['visibility']).toBe('private')
  expect(await read(hidden, someone)).toBeUndefined()
})
