/**
 * Planner screen on the stencil shell: tasks + appointments, completion, recurrence, overdue
 * surfacing, cancel/delete inline confirms, day navigation, the week strip's dots, and
 * server persistence (plans are backed by /api/plans).
 */
import { test, expect } from '../lib/fixtures'
import { inlineConfirm } from '../lib/actions'
import { addTask, awaitOutboxDrained, deepText } from './lib'

function isoDaysFromToday(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

test('empty day shows the planner empty state', async ({ page, signIn }) => {
  await signIn('/planner')
  await expect.poll(() => deepText(page.locator('oyl-planner'))).toContain('Nothing planned for')
})

test('a task due today appears in the agenda and completes via its check', async ({ page, signIn }) => {
  await signIn('/planner')
  await addTask(page, 'Water the plants')
  const row = page.locator('oyl-plan-row')
  await expect(row).toHaveCount(1)
  expect(await deepText(row)).toContain('Water the plants')
  const check = row.locator('button.check')
  await expect(check).toHaveAttribute('aria-checked', 'false')
  await check.click()
  await expect(check).toHaveAttribute('aria-checked', 'true')
  await expect(check).toBeDisabled()
})

test('an overdue task surfaces in the Overdue section on today', async ({ page, signIn }) => {
  await signIn('/planner')
  await addTask(page, 'Should have done this', isoDaysFromToday(-1))
  await expect(page.locator('oyl-planner .section-label.overdue')).toHaveText('Overdue')
  const row = page.locator('oyl-plan-row')
  expect(await deepText(row)).toContain('Should have done this')
  expect(await deepText(row)).toContain('1d ago')
})

test('an appointment logs with start time and shows on its day', async ({ page, signIn }) => {
  await signIn('/planner')
  const form = page.locator('oyl-plan-composer')
  await form.locator('ui-segment [data-value="appointment"]').click()
  await form.locator('ui-field[name="title"] input').fill('Dentist')
  await form.locator('ui-field[name="startsAt"] input').fill(`${isoDaysFromToday(0)}T14:30`)
  await form.locator('ui-field[name="duration"] input').fill('45')
  await form.locator('ui-button[type="submit"] button').click()
  const row = page.locator('oyl-plan-row')
  await expect(row).toHaveCount(1)
  const text = await deepText(row)
  expect(text).toContain('Dentist')
  expect(text).toContain('45m')
  expect(text).toContain('Appointment')
})

test('a repeating task can be created', async ({ page, signIn }) => {
  await signIn('/planner')
  const form = page.locator('oyl-plan-composer')
  await form.locator('ui-segment [data-value="task"]').click()
  await form.locator('ui-field[name="title"] input').fill('Weekly review')
  await form.locator('ui-checkbox[name="repeat"] input').check()
  await form.locator('ui-field[name="repeatN"] input').fill('1')
  await form.locator('select[name="repeatUnit"]').selectOption('weeks')
  await form.locator('ui-button[type="submit"] button').click()
  const row = page.locator('oyl-plan-row')
  await expect(row).toHaveCount(1)
  expect(await deepText(row)).toContain('every week')
})

test('an empty title shows the domain error inline', async ({ page, signIn }) => {
  await signIn('/planner')
  const form = page.locator('oyl-plan-composer')
  await form.locator('ui-button[type="submit"] button').click()
  await expect(form.locator('[data-role="error"]')).toContainText('Give it a title')
  await expect(page.locator('oyl-plan-row')).toHaveCount(0)
})

test('cancel and delete both require inline confirmation', async ({ page, signIn }) => {
  await signIn('/planner')
  await addTask(page, 'Cancel me')
  const row = page.locator('oyl-plan-row')
  await inlineConfirm(row, 'cancelplan', 'no')
  await expect(row.locator('[data-act="cancelplan"]')).toBeVisible()
  await inlineConfirm(row, 'cancelplan', 'yes')
  // A canceled plan keeps its row (badged), still deletable.
  await expect(row).toHaveCount(1)
  expect(await deepText(row)).toContain('Canceled')
  await inlineConfirm(row, 'delete', 'yes')
  await expect(page.locator('oyl-plan-row')).toHaveCount(0)
  await expect.poll(() => deepText(page.locator('oyl-planner'))).toContain('Nothing planned for')
})

test('day navigation moves the agenda day', async ({ page, signIn }) => {
  await signIn('/planner')
  await addTask(page, 'Tomorrow prep', isoDaysFromToday(1))
  // Not visible today...
  await expect.poll(() => deepText(page.locator('oyl-planner'))).toContain('Nothing planned for')
  // ...but visible tomorrow.
  await page.locator('oyl-planner ui-button[data-nav="next"] button').click()
  await expect(page.locator('oyl-plan-row')).toHaveCount(1)
  expect(await deepText(page.locator('oyl-plan-row'))).toContain('Tomorrow prep')
})

test('the week strip marks days with open plans and jumps to them', async ({ page, signIn }) => {
  await signIn('/planner')
  const pills = page.locator('oyl-planner [data-day]')
  await expect(pills).toHaveCount(7)
  await expect(pills.locator('.dot')).toHaveCount(0)
  await addTask(page, 'Strip test', isoDaysFromToday(2))
  await expect(pills.nth(5).locator('.dot')).toHaveCount(1)
  await expect(pills.locator('.dot')).toHaveCount(1)
  await pills.nth(5).click()
  await expect(pills.nth(3)).toHaveAttribute('aria-pressed', 'true') // re-centered
  await expect(page.locator('oyl-plan-row')).toHaveCount(1)
  // Completing it clears the dot (only open plans mark a day).
  await page.locator('oyl-plan-row button.check').click()
  await expect(pills.locator('.dot')).toHaveCount(0)
})

test('plans persist across a reload, including their completed state', async ({ page, signIn }) => {
  await signIn('/planner')
  await addTask(page, 'Persisted task')
  await addTask(page, 'Done task')
  const done = page.locator('oyl-plan-row').filter({ hasText: 'Done task' })
  await done.locator('button.check').click()
  await expect(done.locator('button.check')).toHaveAttribute('aria-checked', 'true')
  await awaitOutboxDrained(page)
  await page.reload()
  await expect(page.locator('oyl-plan-row').filter({ hasText: 'Persisted task' })).toHaveCount(1)
  await expect(page.locator('oyl-plan-row').filter({ hasText: 'Done task' }).locator('button.check')).toHaveAttribute('aria-checked', 'true')
})

test('an appointment and a repeating task survive a reload', async ({ page, signIn }) => {
  await signIn('/planner')
  const form = page.locator('oyl-plan-composer')
  await form.locator('ui-segment [data-value="appointment"]').click()
  await form.locator('ui-field[name="title"] input').fill('Physio')
  await form.locator('ui-field[name="startsAt"] input').fill(`${isoDaysFromToday(0)}T15:30`)
  await form.locator('ui-field[name="duration"] input').fill('45')
  await form.locator('ui-button[type="submit"] button').click()
  await expect(page.locator('oyl-plan-row').filter({ hasText: 'Physio' })).toHaveCount(1)

  await form.locator('ui-segment [data-value="task"]').click()
  await form.locator('ui-field[name="title"] input').fill('Water plants')
  await form.locator('ui-checkbox[name="repeat"] input').check()
  await form.locator('ui-field[name="repeatN"] input').fill('3')
  await form.locator('select[name="repeatUnit"]').selectOption('days')
  await form.locator('ui-button[type="submit"] button').click()
  await expect(page.locator('oyl-plan-row').filter({ hasText: 'Water plants' })).toHaveCount(1)
  const physio = await deepText(page.locator('oyl-plan-row').filter({ hasText: 'Physio' }))
  const plants = await deepText(page.locator('oyl-plan-row').filter({ hasText: 'Water plants' }))

  await awaitOutboxDrained(page)
  await page.reload()
  await expect.poll(() => deepText(page.locator('oyl-plan-row').filter({ hasText: 'Physio' }))).toBe(physio)
  await expect.poll(() => deepText(page.locator('oyl-plan-row').filter({ hasText: 'Water plants' }))).toBe(plants)
  expect(physio).toContain('45m')
  expect(plants).toMatch(/3 days|every 3/i)
})
