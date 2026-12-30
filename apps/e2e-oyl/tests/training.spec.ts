/**
 * Training screen on the stencil shell: logging an activity session from the shared
 * activities catalog (catalog-backed — assertions use unique names, never counts), creating
 * a new activity inline, the day summary, inline delete, and server persistence.
 */
import { test, expect } from '../lib/fixtures'
import { inlineConfirm } from '../lib/actions'
import { awaitOutboxDrained, deepText } from './lib'

const unique = (base: string) => `${base} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const rowsWith = (page: import('@playwright/test').Page, text: string) =>
  page.locator('oyl-training oyl-item-row').filter({ hasText: text })

async function logNew(page: import('@playwright/test').Page, name: string, minutes: string, km = '') {
  const form = page.locator('oyl-activity-form')
  await form.locator('ui-select[name="activity"] select').selectOption({ label: 'New activity…' })
  await form.locator('ui-field[name="newActivity"] input').fill(name)
  await form.locator('ui-field[name="minutes"] input').fill(minutes)
  if (km) await form.locator('ui-field[name="distance"] input').fill(km)
  await form.locator('ui-button[type="submit"] button').click()
}

test('empty state', async ({ page, signIn }) => {
  await signIn('/training')
  await expect(page.locator('oyl-training [data-role="empty"]')).toContainText('No activities logged for')
})

test('a new activity logs a session with minutes and distance that persists', async ({ page, signIn }) => {
  await signIn('/training')
  const name = unique('Trail run')
  await logNew(page, name, '42', '6.5')
  await expect(rowsWith(page, name)).toHaveCount(1)
  await expect.poll(() => deepText(rowsWith(page, name))).toContain('42 min · 6.5 km')
  await expect.poll(() => deepText(page.locator('oyl-training [data-role="summary"]'))).toContain('1 session · 42 min')

  // the activity joined the catalog and is now the picker's selection
  await expect(page.locator('oyl-activity-form ui-select[name="activity"] select option', { hasText: name })).toHaveCount(1)

  await awaitOutboxDrained(page)
  await page.reload()
  await expect(rowsWith(page, name)).toHaveCount(1)
})

test('an empty form logs nothing, and a logged session stays off the Journal', async ({ page, signIn }) => {
  await signIn('/training')
  await page.locator('oyl-activity-form ui-button[type="submit"] button').click()
  await expect.poll(() => deepText(page.locator('oyl-activity-form [data-role="error"]'))).toContain('Enter minutes or a distance')
  await expect(page.locator('oyl-training oyl-item-row')).toHaveCount(0)

  await logNew(page, unique('Swim'), '20')
  await expect(page.locator('oyl-training oyl-item-row')).toHaveCount(1)
  await page.goto('/journal')
  await expect(page.locator('oyl-journal .empty')).toBeVisible()
  await expect(page.locator('oyl-journal oyl-entry-row')).toHaveCount(0)
})

test('deleting a session asks inline and clears it', async ({ page, signIn }) => {
  await signIn('/training')
  const name = unique('Rowing')
  await logNew(page, name, '15')
  const row = rowsWith(page, name)
  await expect(row).toHaveCount(1)
  await inlineConfirm(row, 'delete', 'yes')
  await expect(row).toHaveCount(0)
})
