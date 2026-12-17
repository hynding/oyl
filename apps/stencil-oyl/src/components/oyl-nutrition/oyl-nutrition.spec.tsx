import { render, h, describe, it, expect, vi } from '@stencil/vitest'
import { Consumable, Consumption, DayKey, PlannedMeal, sumNutrients, type Plan } from '@oyl/all-of-oyl'
import { formatDayHeading } from '@oyl/all-of-oyl/format'
import { core } from '../../../vitest-setup.js'

const nav = (root: HTMLElement) => root.shadowRoot!.querySelector('oyl-day-nav')!
const navQ = (root: HTMLElement, sel: string) => nav(root).shadowRoot!.querySelector(sel)
const q = (root: HTMLElement, sel: string) => root.shadowRoot!.querySelector(sel)
const qa = (root: HTMLElement, sel: string) => [...root.shadowRoot!.querySelectorAll(sel)]
const flush = () => new Promise((r) => setTimeout(r, 0))
const today = () => DayKey.from(new Date(), 'UTC')
const at = (t: DayKey, h: number) => new Date(`${t.value}T${String(h).padStart(2, '0')}:00:00Z`)
const tiles = (root: HTMLElement) => qa(root, '[data-role="totals"] .tile b').map((b) => b.textContent)

const oats = new Consumable({ name: 'Oatmeal', slug: 'oatmeal', facts: { calories: 150, protein: 5 } })

async function stores(consumptions: Consumption[] = [], consumables: Consumable[] = [oats]) {
  const { signal } = await core()
  const jRev = signal(0)
  const cRev = signal(0)
  const all = [...consumptions]
  const cs = [...consumables]
  const on = (day: DayKey) => all.filter((c) => DayKey.from(c.occurredAt, 'UTC').equals(day))
  return {
    journal: {
      consumptionsOn: (day: DayKey) => { jRev.get(); return on(day) },
      dailyNutrients: (day: DayKey) => { jRev.get(); return sumNutrients(on(day)) },
      add: vi.fn(async (c: Consumption) => { all.push(c); jRev.set(jRev.get() + 1); return c }),
      remove: vi.fn(async (id: string) => { const i = all.findIndex((c) => c.id === id); if (i >= 0) all.splice(i, 1); jRev.set(jRev.get() + 1) }),
    },
    consumables: { all: () => { cRev.get(); return [...cs] }, add: vi.fn(async (c: Consumable) => { cs.push(c); cRev.set(cRev.get() + 1); return c }) },
    products: { all: () => [] },
  }
}

describe('oyl-nutrition', () => {
  it('shows today, dashed tiles, the composer, the empty state and the catalog', async () => {
    const s = await stores()
    const { root } = await render(<oyl-nutrition store={s.journal} consumables={s.consumables} consumableProducts={s.products} tz="UTC" />)
    expect(navQ(root, 'h2')).toHaveTextContent(formatDayHeading(today()))
    expect(tiles(root)).toEqual(['—', '—', '—', '—', '—'])
    expect(q(root, 'oyl-meal-form')).not.toBeNull()
    expect(q(root, '[data-role="empty"]')).toHaveTextContent(`No meals logged for ${formatDayHeading(today())}`)
    expect(q(root, 'details oyl-consumable-form')).not.toBeNull()
    expect(qa(root, 'ol.catalog li').map((li) => li.textContent)).toEqual(['Oatmeal150 kcal · 5g P'])
    // the catalog sits collapsed under its count
    expect(q(root, 'details.all summary')!.textContent).toBe('All foods (1)')
    expect((q(root, 'details.all') as HTMLDetailsElement).open).toBe(false)
  })

  it('totals the day and lists meals newest first with catalog labels', async () => {
    const t = today()
    const a = new Consumption({ occurredAt: at(t, 8), consumable: { id: oats.id, nutrients: oats.facts }, servings: 2 })
    const b = new Consumption({ occurredAt: at(t, 12), nutrients: { calories: 420.4, protein: 22.5 }, note: 'Stir-fry' })
    const yesterday = new Consumption({ occurredAt: at(t.addDays(-1), 9), nutrients: { calories: 999 } })
    const s = await stores([a, b, yesterday])
    const { root } = await render(<oyl-nutrition store={s.journal} consumables={s.consumables} consumableProducts={s.products} tz="UTC" />)
    expect(tiles(root)).toEqual(['720', '33', '—', '—', '—'])
    expect(qa(root, 'oyl-meal-row').map((r) => (r as any).label)).toEqual(['Stir-fry', 'Oatmeal ×2'])
    expect(q(root, '[data-role="empty"]')).toBeNull()
  })

  it('remove calls the store and announces; logged and added announce', async () => {
    const t = today()
    const a = new Consumption({ occurredAt: at(t, 8), nutrients: { calories: 99 }, note: 'Snack' })
    const s = await stores([a])
    const { root, waitForChanges } = await render(<oyl-nutrition store={s.journal} consumables={s.consumables} consumableProducts={s.products} tz="UTC" />)
    q(root, 'oyl-meal-row')!.dispatchEvent(new CustomEvent('remove', { detail: a.id, bubbles: true }))
    await flush(); await waitForChanges()
    expect(s.journal.remove).toHaveBeenCalledWith(a.id)
    expect(navQ(root, '[aria-live]')).toHaveTextContent('Meal deleted')
    expect(qa(root, 'oyl-meal-row')).toHaveLength(0)
    expect(tiles(root)[0]).toBe('—')
    q(root, 'oyl-meal-form')!.dispatchEvent(new CustomEvent('logged', { bubbles: true }))
    await waitForChanges()
    expect(navQ(root, '[aria-live]')).toHaveTextContent('Meal logged')
    q(root, 'oyl-consumable-form')!.dispatchEvent(new CustomEvent('added', { bubbles: true }))
    await waitForChanges()
    expect(navQ(root, '[aria-live]')).toHaveTextContent('Consumable added')
  })

  it('passes the food search to the composer; a copied catalog row names its source', async () => {
    const { signal } = await core()
    const copy = new Consumable({ name: 'Creamy Peanut Butter — Jif', facts: { calories: 90 }, sourceId: 'off:00051500241288' })
    const s = await stores([], [oats, copy])
    const foodSearch = { availability: signal({ available: false }), search: vi.fn(), get: vi.fn(), copyToCatalog: vi.fn() }
    const { root } = await render(<oyl-nutrition store={s.journal} consumables={s.consumables} consumableProducts={s.products} foodSearch={foodSearch} tz="UTC" />)
    expect((q(root, 'oyl-meal-form') as HTMLElement & { foodSearch: unknown }).foodSearch).toBe(foodSearch)
    const metas = qa(root, 'ol.catalog li .meta').map((m) => m.textContent)
    expect(metas).toEqual(['150 kcal · 5g P', '90 kcal · Open Food Facts'])
  })

  it('the catalog list reacts to an added consumable', async () => {
    const s = await stores()
    const { root, waitForChanges } = await render(<oyl-nutrition store={s.journal} consumables={s.consumables} consumableProducts={s.products} tz="UTC" />)
    await s.consumables.add(new Consumable({ name: 'Banana', slug: 'banana', facts: { calories: 105 } }))
    await flush(); await waitForChanges()
    expect(qa(root, 'ol.catalog li').length).toBe(2)
  })

  it('marks strip days with meals and arrow keys move days unless in a field', async () => {
    const t = today()
    const s = await stores([new Consumption({ occurredAt: at(t.addDays(1), 9), nutrients: { calories: 1 } })])
    const { root, waitForChanges } = await render(<oyl-nutrition store={s.journal} consumables={s.consumables} consumableProducts={s.products} tz="UTC" />)
    const dotted = [...nav(root).shadowRoot!.querySelectorAll('[data-day]')].filter((p) => p.querySelector('.dot')).map((p) => p.getAttribute('data-day'))
    expect(dotted).toEqual([t.addDays(1).value])
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await flush(); await waitForChanges()
    expect(navQ(root, '.rel')).toHaveTextContent('Tomorrow')
    expect(qa(root, 'oyl-meal-row')).toHaveLength(1)
    const input = q(root, 'oyl-meal-form')!.shadowRoot!.querySelector('ui-field[name="servings"]')!.shadowRoot!.querySelector('input')!
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, composed: true }))
    await flush(); await waitForChanges()
    expect(navQ(root, '.rel')).toHaveTextContent('Tomorrow')
  })

  describe('planned meals', () => {
    const banana = new Consumable({ name: 'Banana', slug: 'banana', facts: { calories: 105, protein: 1, servingSize: { amount: 118, unit: 'g', household: '1 medium' } } })
    async function withPlans(plans: PlannedMeal[], consumptions: Consumption[] = []) {
      const s = await stores(consumptions, [oats, banana])
      const { signal } = await core()
      const pRev = signal(0)
      const all = [...plans]
      const planner = {
        agendaFor: (d: DayKey) => { pRev.get(); return all.filter((p) => p.day.equals(d)) as Plan[] },
        add: vi.fn(async (p: Plan) => { all.push(p as PlannedMeal); pRev.set(pRev.get() + 1); return p }),
        complete: vi.fn(async (id: string, on: DayKey, entryId?: string) => { all.find((p) => p.id === id)!.complete(on, entryId as any); pRev.set(pRev.get() + 1) }),
        remove: vi.fn(async (id: string) => { const i = all.findIndex((p) => p.id === id); if (i >= 0) all.splice(i, 1); pRev.set(pRev.get() + 1) }),
      }
      const templates = { all: () => [], save: vi.fn(), remove: vi.fn() }
      const r = await render(<oyl-nutrition store={s.journal} consumables={s.consumables} consumableProducts={s.products} planner={planner} templates={templates} tz="UTC" />)
      return { ...r, s, planner }
    }
    const meal = (title: string, mealType: 'breakfast' | 'dinner', d = today()) =>
      new PlannedMeal({ title, day: d, mealType, items: [{ consumableId: oats.id, servings: 1 }, { consumableId: banana.id, servings: 1.5 }] })

    it('lists the day’s planned meals by slot with their foods and calories, planned vs logged, and the meal planner', async () => {
      const t = today()
      const logged = new Consumption({ occurredAt: at(t, 8), nutrients: { calories: 100 } })
      const { root } = await withPlans([meal('Pasta', 'dinner'), meal('Oats', 'breakfast'), meal('Elsewhere', 'dinner', t.addDays(2))], [logged])
      const rows = qa(root, '[data-role="planned-meals"] oyl-item-row') as any[]
      expect(rows.map((r) => r.label)).toEqual(['Breakfast: Oats', 'Dinner: Pasta'])
      expect(rows[0].lines).toEqual(['1 × Oatmeal', '1½ × Banana (1 medium)'])
      expect(rows[0].value).toBe('308 kcal')
      expect(rows[0].action).toEqual({ act: 'ate', label: 'Ate this' })
      expect(q(root, '[data-role="planned-summary"]')).toHaveTextContent('Planned 615 kcal · logged 100 kcal')
      expect(q(root, 'oyl-meal-planner')).not.toBeNull()
      const dotted = [...nav(root).shadowRoot!.querySelectorAll('[data-day]')].filter((p) => p.querySelector('.dot')).map((p) => p.getAttribute('data-day'))
      expect(dotted).toEqual([t.value, t.addDays(2).value])
    })

    it('Ate this logs every food with its servings and completes the plan with the first', async () => {
      const m = meal('Oats', 'breakfast')
      const { root, s, planner, waitForChanges } = await withPlans([m])
      q(root, '[data-role="planned-meals"] oyl-item-row')!.dispatchEvent(new CustomEvent('act', { detail: { act: 'ate', itemId: m.id }, bubbles: true, composed: true }))
      await flush(); await flush(); await waitForChanges()
      const added = s.journal.add.mock.calls.map((c) => c[0] as Consumption)
      expect(added.map((c) => [c.consumableId, c.servings, c.nutrients.calories])).toEqual([[oats.id, 1, 150], [banana.id, 1.5, 105]])
      expect(planner.complete).toHaveBeenCalledWith(m.id, m.day, added[0]!.id)
      const row = q(root, '[data-role="planned-meals"] oyl-item-row') as any
      expect(row.value).toBe('Eaten')
      expect(row.action).toBeUndefined()
      expect(tiles(root)[0]).toBe('308')
    })

    it('a second Ate this while the first runs logs nothing more', async () => {
      const m = meal('Oats', 'breakfast')
      const { root, s, planner, waitForChanges } = await withPlans([m])
      const row = q(root, '[data-role="planned-meals"] oyl-item-row')!
      const ate = () => row.dispatchEvent(new CustomEvent('act', { detail: { act: 'ate', itemId: m.id }, bubbles: true, composed: true }))
      ate(); ate()
      await flush(); await flush(); await waitForChanges()
      expect(s.journal.add).toHaveBeenCalledTimes(2)
      expect(planner.complete).toHaveBeenCalledTimes(1)
    })

    it('Ate this on another day files the meal at noon of that day', async () => {
      const d = today().addDays(-1)
      const m = meal('Oats', 'breakfast', d)
      const { root, s, waitForChanges } = await withPlans([m])
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
      await flush(); await waitForChanges()
      q(root, '[data-role="planned-meals"] oyl-item-row')!.dispatchEvent(new CustomEvent('act', { detail: { act: 'ate', itemId: m.id }, bubbles: true, composed: true }))
      await flush(); await flush(); await waitForChanges()
      expect((s.journal.add.mock.calls[0]![0] as Consumption).occurredAt.toISOString()).toBe(`${d.value}T12:00:00.000Z`)
    })

    it('removing a planned meal goes through the planner; without a planner there is no plan section', async () => {
      const m = meal('Oats', 'breakfast')
      const { root, planner, waitForChanges } = await withPlans([m])
      q(root, '[data-role="planned-meals"] oyl-item-row')!.dispatchEvent(new CustomEvent('remove', { detail: m.id, bubbles: true, composed: true }))
      await flush(); await waitForChanges()
      expect(planner.remove).toHaveBeenCalledWith(m.id)
      expect(q(root, '[data-role="planned-meals"]')).toBeNull()
      const s = await stores()
      const plain = await render(<oyl-nutrition store={s.journal} consumables={s.consumables} consumableProducts={s.products} tz="UTC" />)
      expect(q(plain.root, 'oyl-meal-planner')).toBeNull()
    })
  })
})
