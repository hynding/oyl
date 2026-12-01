import { render, h, describe, it, expect, vi } from '@stencil/vitest'
import { Consumable, DayKey, MealTemplate, type Plan } from '@oyl/all-of-oyl'
import { core } from '../../../vitest-setup.js'

const q = (root: HTMLElement, sel: string) => root.shadowRoot!.querySelector(sel)
const field = (root: HTMLElement, name: string) => q(root, `ui-field[name="${name}"]`) as (HTMLElement & { value: string }) | null
const select = (root: HTMLElement, name: string) => q(root, `ui-select[name="${name}"]`) as (HTMLElement & { value: string; options: { value: string; label: string }[] }) | null
const pick = (root: HTMLElement, name: string, value: string) => select(root, name)!.dispatchEvent(new CustomEvent('uiChange', { detail: { value }, bubbles: true, composed: true }))
const click = (el: Element) => (el.shadowRoot?.querySelector('button, a') ?? el).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
const act = (root: HTMLElement, name: string) => q(root, `ui-button[data-act="${name}"]`)!
const flush = () => new Promise((r) => setTimeout(r, 0))
const day = DayKey.of('2026-12-02')

const oats = new Consumable({ name: 'Rolled oats', slug: 'oats', facts: { calories: 150, protein: 5 } })
const banana = new Consumable({ name: 'Banana', slug: 'banana', facts: { calories: 105, protein: 1 } })
const egg = new Consumable({ name: 'Egg', slug: 'egg', facts: { calories: 72, protein: 6 } })
const library = new MealTemplate({ name: 'Oatmeal with banana', slug: 'oatmeal_banana', mealType: 'breakfast', notes: 'Warm.', items: [{ consumableId: oats.id, servings: 1 }, { consumableId: banana.id, servings: 1 }] }, { visibility: 'public' })
const lunch = new MealTemplate({ name: 'Egg plate', slug: 'egg_plate', mealType: 'lunch', items: [{ consumableId: egg.id, servings: 2 }] }, { visibility: 'public' })
const mine = new MealTemplate({ name: 'My oats', slug: 'my_oats', mealType: 'breakfast', items: [{ consumableId: oats.id, servings: 2 }] }, { visibility: 'private' })

async function stores(templates: MealTemplate[] = [mine, library, lunch]) {
  const { signal } = await core()
  const rev = signal(0)
  const all = [...templates]
  return {
    templates: {
      all: () => { rev.get(); return [...all] },
      save: vi.fn(async (t: MealTemplate) => { all.push(t); rev.set(rev.get() + 1); return t }),
      remove: vi.fn(async (id: string) => { const i = all.findIndex((t) => t.id === id); if (i >= 0) all.splice(i, 1); rev.set(rev.get() + 1) }),
    },
    consumables: { all: () => [oats, banana, egg] },
    planner: { add: vi.fn(async (p: Plan) => p) },
  }
}
const mount = (s: Awaited<ReturnType<typeof stores>>) =>
  render(<oyl-meal-planner templates={s.templates} consumables={s.consumables} planner={s.planner} day={day} />)

describe('oyl-meal-planner', () => {
  it('starts on breakfast: the slot’s library meals first, then mine, then build-your-own; loads the first', async () => {
    const s = await stores()
    const { root } = await mount(s)
    expect(select(root, 'mealType')!.value).toBe('breakfast')
    expect(select(root, 'template')!.options.map((o) => o.label)).toEqual(['Oatmeal with banana', 'My oats (mine)', 'Build my own'])
    expect(field(root, 'title')!.value).toBe('Oatmeal with banana')
    expect(q(root, '[data-role="notes"]')).toHaveTextContent('Warm.')
    expect((q(root, 'oyl-meal-items-editor') as any).items).toHaveLength(2)
    expect(q(root, '[data-role="meal-totals"]')).toHaveTextContent('255 kcal · 6g P')
  })

  it('switching the slot offers that slot’s meals', async () => {
    const s = await stores()
    const { root, waitForChanges } = await mount(s)
    pick(root, 'mealType', 'lunch')
    await waitForChanges()
    expect(select(root, 'template')!.options.map((o) => o.label)).toEqual(['Egg plate', 'Build my own'])
    expect(q(root, '[data-role="meal-totals"]')).toHaveTextContent('144 kcal')
    pick(root, 'mealType', 'dinner')
    await waitForChanges()
    expect(select(root, 'template')!.value).toBe('')
    expect((q(root, 'oyl-meal-items-editor') as any).items).toHaveLength(0)
    expect((act(root, 'plan-meal') as any).disabled).toBe(true)
  })

  it('adjusts servings and plans a multi-food snapshot with its slot and template', async () => {
    const s = await stores()
    const { root, waitForChanges } = await mount(s)
    q(root, 'oyl-meal-items-editor')!.dispatchEvent(new CustomEvent('itemsChange', { detail: [{ consumableId: oats.id, servings: 1.5 }, { consumableId: banana.id, servings: 1 }], bubbles: true, composed: true }))
    await waitForChanges()
    click(act(root, 'plan-meal'))
    await flush(); await waitForChanges()
    const plan = s.planner.add.mock.calls[0][0] as any
    expect([plan.kind, plan.title, plan.day.value, plan.mealType, plan.templateId]).toEqual(['planned-meal', 'Oatmeal with banana', '2026-12-02', 'breakfast', library.id])
    expect(plan.items).toEqual([{ consumableId: oats.id, servings: 1.5 }, { consumableId: banana.id, servings: 1 }])
    expect(library.items[0]!.servings).toBe(1)
    expect(q(root, '[data-role="status"]')).toHaveTextContent('Breakfast planned for')
  })

  it('Save as my meal keeps the plate as a private template and selects it; mine can be deleted; a name is required', async () => {
    const s = await stores()
    const { root, waitForChanges } = await mount(s)
    click(act(root, 'save-meal'))
    await flush(); await waitForChanges()
    expect(q(root, '[data-role="error"]')).toHaveTextContent('Name your meal')
    field(root, 'myName')!.value = 'Big oats'
    click(act(root, 'save-meal'))
    await flush(); await waitForChanges()
    const saved = s.templates.save.mock.calls[0][0] as MealTemplate
    expect([saved.name, saved.slug, saved.mealType, saved.toJSON()['visibility'], saved.notes]).toEqual(['Big oats', 'big_oats', 'breakfast', 'private', 'Warm.'])
    expect(select(root, 'template')!.value).toBe(saved.id)
    click(act(root, 'delete-meal'))
    await waitForChanges()
    expect(s.templates.remove).not.toHaveBeenCalled()
    click(act(root, 'cancel-delete-meal'))
    await waitForChanges()
    expect(q(root, 'ui-button[data-act="confirm-delete-meal"]')).toBeNull()
    click(act(root, 'delete-meal'))
    await waitForChanges()
    click(act(root, 'confirm-delete-meal'))
    await flush(); await waitForChanges()
    expect(s.templates.remove).toHaveBeenCalledWith(saved.id)
  })

  it('a double click on Add to day plans once', async () => {
    const s = await stores()
    let release = () => {}
    s.planner.add.mockImplementationOnce((p: Plan) => new Promise((r) => { release = () => r(p) }))
    const { root, waitForChanges } = await mount(s)
    click(act(root, 'plan-meal'))
    click(act(root, 'plan-meal'))
    release()
    await flush(); await waitForChanges()
    expect(s.planner.add).toHaveBeenCalledTimes(1)
  })

  it('a new food in the catalog keeps the plate being built (empty library)', async () => {
    const { signal } = await core()
    const cRev = signal(0)
    const foods = [oats]
    const s = await stores([])
    const consumables = { all: () => { cRev.get(); return [...foods] } }
    const { root, waitForChanges } = await render(<oyl-meal-planner templates={s.templates} consumables={consumables} planner={s.planner} day={day} />)
    q(root, 'oyl-meal-items-editor')!.dispatchEvent(new CustomEvent('itemsChange', { detail: [{ consumableId: oats.id, servings: 2 }], bubbles: true, composed: true }))
    await waitForChanges()
    field(root, 'title')!.value = 'Second breakfast'
    foods.push(banana); cRev.set(1)
    await flush(); await waitForChanges()
    expect((q(root, 'oyl-meal-items-editor') as any).items).toEqual([{ consumableId: oats.id, servings: 2 }])
    expect((q(root, 'oyl-meal-items-editor') as any).catalog).toHaveLength(2)
  })

  it('with no templates it explains where the library comes from and starts an empty plate', async () => {
    const s = await stores([])
    const { root } = await mount(s)
    expect(q(root, '[data-role="no-templates"]')).toHaveTextContent('publish the starter library')
    expect(select(root, 'template')!.options.map((o) => o.label)).toEqual(['Build my own'])
  })
})
