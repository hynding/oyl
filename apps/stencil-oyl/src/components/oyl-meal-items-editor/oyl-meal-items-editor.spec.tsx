import { render, h, describe, it, expect, vi } from '@stencil/vitest'
import { Consumable, type MealItem } from '@oyl/all-of-oyl'

const q = (root: HTMLElement, sel: string) => root.shadowRoot!.querySelector(sel) as HTMLElement
const qa = (root: HTMLElement, sel: string) => [...root.shadowRoot!.querySelectorAll(sel)] as HTMLElement[]
const tap = (b: Element) => b.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
function choose(sel: HTMLSelectElement, value: string) {
  sel.value = value
  const ev = document.createEvent('Event'); ev.initEvent('change', true, true)
  sel.dispatchEvent(ev)
}

const oats = new Consumable({ name: 'Rolled oats', slug: 'oats', facts: { calories: 150, servingSize: { amount: 40, unit: 'g', household: '½ cup dry' } } })
const banana = new Consumable({ name: 'Banana', slug: 'banana', facts: { calories: 105 } })
const egg = new Consumable({ name: 'Egg', slug: 'egg', facts: { calories: 72 } })
const items: MealItem[] = [{ consumableId: oats.id, servings: 1 }, { consumableId: banana.id, servings: 0.5 }]

async function mount(list: MealItem[] = items) {
  const r = await render(<oyl-meal-items-editor items={list} catalog={[oats, banana, egg]} />)
  const changed = vi.fn()
  r.root.addEventListener('itemsChange', (e) => changed((e as CustomEvent).detail))
  return { ...r, changed }
}

describe('oyl-meal-items-editor', () => {
  it('lists each food with its household serving and servings as fractions', async () => {
    const { root } = await mount()
    const rows = qa(root, '[data-role="item"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Rolled oats')
    expect(rows[0]).toHaveTextContent('serving: ½ cup dry')
    expect(qa(root, 'output').map((o) => o.textContent)).toEqual(['1', '½'])
    expect((q(root, 'button[data-act="less"][data-index="1"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('steps servings by a half and removes a food (never the last one)', async () => {
    const { root, changed } = await mount()
    tap(q(root, 'button[data-act="more"][data-index="0"]'))
    expect(changed.mock.calls[0][0]).toEqual([{ consumableId: oats.id, servings: 1.5 }, items[1]])
    tap(q(root, 'button[data-act="less"][data-index="0"]'))
    expect(changed.mock.calls[1][0][0].servings).toBe(0.5)
    tap(q(root, 'button[data-act="remove"][data-index="1"]'))
    expect(changed.mock.calls[2][0]).toEqual([items[0]])
    const single = await mount([items[0]!])
    expect((q(single.root, 'button[data-act="remove"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('swaps a food keeping its servings, and adds a food at one serving', async () => {
    const { root, changed } = await mount()
    choose(q(root, 'select[data-act="swap"][data-index="1"]') as HTMLSelectElement, egg.id)
    expect(changed.mock.calls[0][0]).toEqual([items[0], { consumableId: egg.id, servings: 0.5 }])
    const add = q(root, 'select[data-act="add"]') as HTMLSelectElement
    choose(add, egg.id)
    expect(changed.mock.calls[1][0]).toEqual([...items, { consumableId: egg.id, servings: 1 }])
    expect(add.value).toBe('')
  })
})
