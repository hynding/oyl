/**
 * Workout routines on the Training screen: an admin publishes the starter library from
 * Status (idempotent — fixed ids, and any admin may re-publish), then plans a routine for
 * the day with the steppers and "Apply progression", marks it done (a "Workout" session
 * that completes the plan), and keeps an adjusted copy as a private routine. Everything
 * survives a reload. The library is shared, so assertions pick routines by name.
 */
import { test, expect, registerUser } from '../lib/fixtures'
import { API_URL } from '../lib/urls'
import type { Page } from '@playwright/test'
import { awaitOutboxDrained, deepText } from './lib'

test.use({ admin: true })

const planner = (page: Page) => page.locator('oyl-workout-planner')
const editor = (page: Page) => planner(page).locator('oyl-workout-editor')
const act = (page: Page, name: string) => planner(page).locator(`ui-button[data-act="${name}"] button`)
const workoutRows = (page: Page) => page.locator('oyl-training [data-role="workouts"] oyl-item-row')
const step = (page: Page, i: number, field: string, dir: 1 | -1) =>
  editor(page).locator(`button[data-index="${i}"][data-field="${field}"][data-dir="${dir}"]`)

async function publishLibrary(page: Page) {
  await page.goto('/status')
  await page.locator('oyl-status ui-button[data-act="publish-library"] button').click()
  await expect.poll(() => deepText(page.locator('oyl-notice-host'))).toContain('starter routines to the shared library')
  await awaitOutboxDrained(page)
}

async function pickRoutine(page: Page, label: string) {
  await planner(page).locator('ui-select[name="routine"] select').selectOption({ label })
}

test('plan a library routine with adjustments, mark it done, and it all persists', async ({ page, signIn }) => {
  await signIn('/status')
  await publishLibrary(page)
  await page.goto('/training')
  await pickRoutine(page, 'Push day')
  await expect.poll(() => deepText(editor(page).locator('[data-role="exercise"]').first())).toContain('Bench press')

  // Bench press starts at 4 × 8 @ 40 kg: one load step, then the routine's progression (+2.5 kg).
  await step(page, 0, 'load', 1).click()
  await expect(editor(page).locator('[data-role="exercise"]').first().locator('[data-field="load"] output')).toHaveText('42.5 kg')
  await act(page, 'progress').click()
  await expect(editor(page).locator('[data-role="exercise"]').first().locator('[data-field="load"] output')).toHaveText('45 kg')
  await act(page, 'plan').click()

  await expect(workoutRows(page)).toHaveCount(1)
  await expect.poll(() => deepText(workoutRows(page))).toContain('Bench press: 4 × 8 reps @ 45 kg')

  await workoutRows(page).locator('button[data-act="done"]').click()
  await expect.poll(() => deepText(workoutRows(page))).toContain('Done')
  await expect(page.locator('oyl-training ol li oyl-item-row').filter({ hasText: 'Workout' })).toHaveCount(1)

  await awaitOutboxDrained(page)
  await page.reload()
  await expect(workoutRows(page)).toHaveCount(1)
  await expect.poll(() => deepText(workoutRows(page))).toContain('Done')
  await expect(page.locator('oyl-training ol li oyl-item-row').filter({ hasText: 'Workout' })).toHaveCount(1)

  // A planned workout is a plan: the Planner agenda lists it too.
  await page.goto('/planner')
  await expect.poll(() => deepText(page.locator('oyl-planner'))).toContain('Push day')
})

test('save an adjusted routine as my own, find it after a reload, then delete it', async ({ page, signIn }) => {
  await signIn('/status')
  await publishLibrary(page)
  await page.goto('/training')
  await pickRoutine(page, 'Easy run')
  await expect(editor(page).locator('[data-role="exercise"]')).toHaveCount(1) // the one-exercise routine is loaded
  await step(page, 0, 'amount', 1).click()
  await expect(editor(page).locator('[data-field="amount"] output')).toHaveText('5.5 km')
  const name = `My run ${Date.now().toString(36)}`
  await planner(page).locator('summary').click()
  await planner(page).locator('ui-field[name="myName"] input').fill(name)
  await act(page, 'save-mine').click()
  await expect(planner(page).locator('ui-select[name="routine"] select option', { hasText: `${name} (mine)` })).toHaveCount(1)

  await awaitOutboxDrained(page)
  await page.reload()
  await pickRoutine(page, `${name} (mine)`)
  await expect(editor(page).locator('[data-role="exercise"]')).toHaveCount(1)
  await expect(editor(page).locator('[data-field="amount"] output')).toHaveText('5.5 km')
  await planner(page).locator('summary').click()
  await act(page, 'delete-mine').click()
  await expect(planner(page).locator('ui-select[name="routine"] select option', { hasText: name })).toHaveCount(0)
  await awaitOutboxDrained(page)
  await page.reload()
  await expect(planner(page).locator('ui-select[name="routine"] select option', { hasText: 'Easy run' })).toHaveCount(1)
  await expect(planner(page).locator('ui-select[name="routine"] select option', { hasText: name })).toHaveCount(0)
})

test('the library is admin-managed: another person cannot change or delete it, only 404s (both backends)', async ({ request }) => {
  const admin = await registerUser(request, { admin: true })
  const someone = await registerUser(request)
  const as = (u: { jwt: string }) => ({ Authorization: `Bearer ${u.jwt}` })
  const id = crypto.randomUUID()
  const routine = { recordId: id, name: 'Library row', slug: 'library_row', category: 'strength', exercises: [{ name: 'Push-ups', sets: 3, target: { kind: 'reps', amount: 10 } }], visibility: 'public' }
  expect((await request.put(`${API_URL}/workout-routines/${id}`, { headers: as(admin), data: { data: routine } })).ok()).toBe(true)

  // A 404 (not 403): the client reads 401/403 as an expired session and signs the person out.
  expect((await request.put(`${API_URL}/workout-routines/${id}`, { headers: as(someone), data: { data: { ...routine, name: 'Hijacked' } } })).status()).toBe(404)
  expect((await request.delete(`${API_URL}/workout-routines/${id}`, { headers: as(someone) })).status()).toBe(404)
  const row = ((await (await request.get(`${API_URL}/workout-routines/${id}`, { headers: as(someone) })).json()) as { data: Record<string, unknown> }).data
  expect(row).toMatchObject({ name: 'Library row', visibility: 'public' })

  // Anyone else's "public" routine is stored private.
  const mine = crypto.randomUUID()
  expect((await request.put(`${API_URL}/workout-routines/${mine}`, { headers: as(someone), data: { data: { ...routine, recordId: mine } } })).ok()).toBe(true)
  const back = ((await (await request.get(`${API_URL}/workout-routines/${mine}`, { headers: as(someone) })).json()) as { data: Record<string, unknown> }).data
  expect(back['visibility']).toBe('private')
})
