/**
 * App helpers for the specs. Playwright CSS pierces open shadow roots; the conventions:
 * `ui-button[data-act=…] button` for actions, nav anchors in `oyl-nav ui-nav a`, form inputs
 * inside their primitives (`ui-field[name=…] input`, `ui-select[name=…] select`), and
 * `deepText()` for text on shadow hosts (Playwright's textContent stops at shadow roots).
 */
import { expect, type Locator, type Page } from '@playwright/test'
export { awaitOutboxDrained, primeLocalMode } from '../lib/actions'
import { awaitOutboxDrained } from '../lib/actions'

/** Navigate via the primary nav (exercises the link interceptor, not page.goto). */
export async function navTo(page: Page, route: string): Promise<void> {
  await page.locator(`oyl-nav ui-nav a[href="/${route}"]`).click()
  await expect(page).toHaveURL(`/${route}`)
}

/** The rendered text of an element INCLUDING its shadow tree (textContent stops at shadow roots). */
export function deepText(locator: Locator): Promise<string> {
  return locator.evaluate((el) => {
    const walk = (n: Node): string =>
      ((n as Element).shadowRoot ? walk((n as Element).shadowRoot!) : '') +
      [...n.childNodes].map((c) => (c.nodeType === 3 ? c.textContent ?? '' : c.nodeType === 1 ? walk(c) : '')).join('')
    return walk(el)
  })
}

/** Add a journal note through the stencil composer. */
export async function addNote(page: Page, text: string, tags?: string): Promise<void> {
  const form = page.locator('oyl-log-form')
  await form.locator('ui-segment [data-value="note"]').click()
  await form.locator('ui-textarea[name="text"] textarea').fill(text)
  if (tags) await form.locator('ui-field[name="tags"] input').fill(tags)
  await form.locator('ui-button[type="submit"] button').click()
}

/** Add a task through the stencil planner composer (due defaults to the shown day). */
export async function addTask(page: Page, title: string, due?: string): Promise<void> {
  const form = page.locator('oyl-plan-composer')
  await form.locator('ui-segment [data-value="task"]').click()
  await form.locator('ui-field[name="title"] input').fill(title)
  if (due) await form.locator('ui-field[name="due"] input').fill(due)
  await form.locator('ui-button[type="submit"] button').click()
}

/** Add a consumable to the catalog through the stencil nutrition screen's disclosure form. */
export async function addConsumable(page: Page, name: string, calories: string): Promise<void> {
  const details = page.locator('oyl-nutrition .catalog-section details.new')
  if (!(await details.evaluate((d) => (d as HTMLDetailsElement).open))) await details.locator('summary').click()
  const form = page.locator('oyl-consumable-form')
  await form.locator('ui-field[name="name"] input').fill(name)
  await form.locator('ui-field[name="calories"] input').fill(calories)
  await form.locator('ui-button[type="submit"] button').click()
}

/** Log an ad-hoc meal through the stencil meal composer. */
export async function logAdhoc(page: Page, note: string, calories: string, protein?: string): Promise<void> {
  const form = page.locator('oyl-meal-form')
  await form.locator('ui-segment [data-value="adhoc"]').click()
  await form.locator('ui-field[name="note"] input').fill(note)
  await form.locator('ui-field[name="calories"] input').fill(calories)
  if (protein) await form.locator('ui-field[name="protein"] input').fill(protein)
  await form.locator('ui-button[type="submit"] button').click()
}

/** Food database search in the meal composer: switch to "Search foods" and type a query. */
export async function searchFood(page: Page, q: string): Promise<void> {
  const form = page.locator('oyl-meal-form')
  await form.locator('ui-segment[name="mode"] [data-value="search"]').click()
  await page.locator('oyl-food-search ui-field[name="foodQuery"] input').fill(q)
}

/** The food-search result row for `name` (exact name match). */
export function foodRow(page: Page, name: string): Locator {
  const exact = new RegExp(`^${name.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')}$`)
  return page.locator('oyl-food-search ol.food-results li').filter({ has: page.locator('.name', { hasText: exact }) })
}

/** Pick a search hit, optionally choose a serving by its label, and add it to the catalog. */
export async function pickFood(page: Page, name: string, servingLabel?: string): Promise<void> {
  const row = foodRow(page, name)
  await row.locator('ui-button[data-act="pick"] button').click()
  if (servingLabel) await row.locator('ui-select[name="serving"] select').selectOption({ label: servingLabel })
  await row.locator('ui-button[data-act="add-food"] button').click()
}

/** Open a collapsed `<details>` (scoped — several exist per screen) if it is not already open. */
async function openDetails(details: Locator): Promise<void> {
  if (!(await details.evaluate((d) => (d as HTMLDetailsElement).open))) await details.locator('summary').click()
}

/** Log an expense through the stencil finance composer (cash unless `accountLabel` is given). */
export async function addExpense(page: Page, amount: string, category = 'groceries', accountLabel?: string): Promise<void> {
  const form = page.locator('oyl-transaction-form')
  await form.locator('ui-segment [data-value="expense"]').click()
  if (accountLabel !== undefined) await form.locator('ui-select[name="account"] select').selectOption({ label: accountLabel })
  await form.locator('ui-field[name="amount"] input').fill(amount)
  await form.locator('ui-select[name="category"] select').selectOption(category)
  await form.locator('ui-button[type="submit"] button').click()
}

/** Add an account through the Accounts section's disclosure form. */
export async function addAccount(page: Page, name: string, currency = 'USD'): Promise<void> {
  await openDetails(page.locator('oyl-finance section.accounts details'))
  const form = page.locator('oyl-account-form')
  await form.locator('ui-field[name="name"] input').fill(name)
  await form.locator('ui-select[name="currency"] select').selectOption(currency)
  await form.locator('ui-button[type="submit"] button').click()
}

/** Add a budget through the Budgets section's disclosure form. */
export async function addBudget(page: Page, category: string, limit: string): Promise<void> {
  await openDetails(page.locator('oyl-finance section.budgets details'))
  const form = page.locator('oyl-budget-form')
  await form.locator('ui-select[name="category"] select').selectOption(category)
  await form.locator('ui-field[name="limit"] input').fill(limit)
  await form.locator('ui-button[type="submit"] button').click()
}

export type VaultKind = 'documents' | 'possessions' | 'subscriptions' | 'contacts'

/** Show a vault kind (segment) and open its "New …" disclosure form. */
export async function vaultKind(page: Page, kind: VaultKind): Promise<void> {
  await page.locator(`oyl-vault ui-segment [data-value="${kind}"]`).click()
  await openDetails(page.locator(`oyl-vault section.${kind} details`))
}

export async function addDocument(page: Page, name: string, kind: string, expiresOn?: string): Promise<void> {
  await vaultKind(page, 'documents')
  const form = page.locator('oyl-document-form')
  await form.locator('ui-field[name="name"] input').fill(name)
  await form.locator('ui-field[name="kind"] input').fill(kind)
  if (expiresOn) await form.locator('ui-field[name="expiresOn"] input').fill(expiresOn)
  await form.locator('ui-button[type="submit"] button').click()
}

export async function addSubscription(page: Page, name: string, amount: string, anchor: string, opts: { unit?: string; category?: string } = {}): Promise<void> {
  await vaultKind(page, 'subscriptions')
  const form = page.locator('oyl-subscription-form')
  await form.locator('ui-field[name="name"] input').fill(name)
  await form.locator('ui-field[name="amount"] input').fill(amount)
  if (opts.unit) await form.locator('ui-select[name="cadenceUnit"] select').selectOption(opts.unit)
  await form.locator('ui-field[name="anchor"] input').fill(anchor)
  if (opts.category) await form.locator('ui-select[name="category"] select').selectOption(opts.category)
  await form.locator('ui-button[type="submit"] button').click()
}

export async function addContact(page: Page, name: string): Promise<void> {
  await vaultKind(page, 'contacts')
  const form = page.locator('oyl-contact-form')
  await form.locator('ui-field[name="name"] input').fill(name)
  await form.locator('ui-button[type="submit"] button').click()
}

/** Click a ui-button by its data-act (the inner control, as a user would). */
export function act(scope: Locator | Page, name: string): Locator {
  return scope.locator(`ui-button[data-act="${name}"] button`)
}



/** Add a goal through the Goals screen's disclosure form (preset by label; period only when given). */
export async function addGoal(page: Page, opts: { preset?: string; name?: string; target: string; period?: string }): Promise<void> {
  await openDetails(page.locator('oyl-goals details'))
  const form = page.locator('oyl-goal-form')
  if (opts.preset) await form.locator('ui-select[name="preset"] select').selectOption({ label: opts.preset })
  if (opts.name) await form.locator('ui-field[name="name"] input').fill(opts.name)
  await form.locator('ui-field[name="target"] input').fill(opts.target)
  if (opts.period) await form.locator('ui-select[name="period"] select').selectOption(opts.period)
  await form.locator('ui-button[type="submit"] button').click()
}

/**
 * Admin: publish the starter workout + meal libraries from Status and wait for the drain.
 * Tests publish concurrently from different admin accounts: a starter food another admin
 * created between this one's read and its PUT is refused with a 404 (only a creator may
 * change a consumable) — expected, and settled by the outbox — so it's allowed here.
 */
export async function publishLibrary(page: Page, hygiene: { allow: (re: RegExp) => void }): Promise<void> {
  hygiene.allow(/\/api\/consumables\/5a17f000-/)
  await page.goto('/status')
  await page.locator('oyl-status ui-button[data-act="publish-library"] button').click()
  // ~50 queued writes drain before the notice: allow for a loaded machine.
  await expect.poll(() => deepText(page.locator('oyl-notice-host')), { timeout: 20_000 }).toContain('to the shared library')
  await awaitOutboxDrained(page, 30_000)
}
