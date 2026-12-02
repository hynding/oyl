import { render, h, describe, it, expect, vi, afterEach } from '@stencil/vitest'
import type { SeedFood, SeedFoodSummary } from '@oyl/all-of-oyl'
import { core } from '../../../vitest-setup.js'
import FIXTURE from '../../../../../packages/all-of-oyl/src/nutrition/seed-food.fixtures.json'

const FOODS = FIXTURE as unknown as Record<string, SeedFood>
const banana = FOODS['fdc:173944']!
const jif = FOODS['off:00051500241288']!

const summary = (f: SeedFood, energy: number): SeedFoodSummary => ({
  id: f.id, kind: f.kind, name: f.name, ...(f.brand ? { brand: f.brand } : {}), basis: f.basis,
  per100: { energy }, source: f.source,
})
const BANANA = summary(banana, 89)
const JIF = summary(jif, 600)

const q = (root: HTMLElement, sel: string) => root.shadowRoot!.querySelector(sel)
const qa = (root: HTMLElement, sel: string) => [...root.shadowRoot!.querySelectorAll(sel)]
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const click = (el: Element) => {
  const inner = el.shadowRoot?.querySelector('button') ?? el
  inner.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
}
const type = (root: HTMLElement, value: string) => {
  const f = q(root, 'ui-field[name="foodQuery"]') as HTMLElement & { value: string }
  f.value = value
  f.dispatchEvent(new CustomEvent('uiInput', { detail: { value }, bubbles: true, composed: true }))
}
const seg = (root: HTMLElement, value: string) =>
  q(root, 'ui-segment')!.dispatchEvent(new CustomEvent('uiChange', { detail: { value }, bubbles: true, composed: true }))
const flush = () => new Promise((r) => setTimeout(r, 0))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const DEBOUNCE = 250

async function fakeStore(over: Record<string, unknown> = {}) {
  const { signal } = await core()
  return {
    availability: signal({ available: true, release: 'v2026.11.18' } as Record<string, unknown>),
    search: vi.fn(async () => ({ items: [BANANA, JIF], hasMore: false })),
    get: vi.fn(async (id: string) => FOODS[id]),
    copyToCatalog: vi.fn(async () => ({ consumableId: 'c-1', name: 'Bananas, raw (cup, sliced)', reused: false })),
    ...over,
  }
}
const catalog = { consumables: { all: () => [], add: vi.fn() }, consumableProducts: { all: () => [], add: vi.fn() } }

async function mount(store: Awaited<ReturnType<typeof fakeStore>>) {
  return render(<oyl-food-search store={store} consumables={catalog.consumables} consumableProducts={catalog.consumableProducts} />)
}

/** Type, let the debounce fire, and settle the render. */
async function search(r: Awaited<ReturnType<typeof mount>>, value: string) {
  type(r.root, value)
  await wait(DEBOUNCE + 20)
  await flush(); await r.waitForChanges()
}

afterEach(() => vi.useRealTimers())

describe('oyl-food-search', () => {
  it('waits for 2+ characters and searches once, 250 ms after the last keystroke', async () => {
    const store = await fakeStore()
    const r = await mount(store)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    type(r.root, 'b')
    vi.advanceTimersByTime(DEBOUNCE + 10)
    expect(store.search).not.toHaveBeenCalled()
    type(r.root, 'ba')
    vi.advanceTimersByTime(100)
    type(r.root, 'ban')
    vi.advanceTimersByTime(DEBOUNCE - 1)
    expect(store.search).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(store.search).toHaveBeenCalledTimes(1)
    expect(store.search).toHaveBeenCalledWith({ q: 'ban', page: 1 })
  })

  it('renders each hit with its name, meta and a pick button', async () => {
    const r = await mount(await fakeStore())
    await search(r, 'banana')
    const rows = qa(r.root, 'ol.food-results li')
    expect(rows).toHaveLength(2)
    expect(text(rows[0]!.querySelector('.name'))).toBe('Bananas, raw')
    expect(text(rows[0]!.querySelector('.meta'))).toBe('89 kcal per 100 g · USDA')
    expect(text(rows[1]!.querySelector('.meta'))).toBe('Jif · 600 kcal per 100 g · Open Food Facts')
    expect(rows[0]!.querySelector('ui-button[data-act="pick"]')).not.toBeNull()
  })

  it('ignores a stale response that lands after a newer one', async () => {
    let releaseFirst!: (v: unknown) => void
    const search1 = vi.fn()
      .mockImplementationOnce(() => new Promise((res) => { releaseFirst = res }))
      .mockImplementationOnce(async () => ({ items: [JIF], hasMore: false }))
    const r = await mount(await fakeStore({ search: search1 }))
    await search(r, 'ban')
    await search(r, 'jif')
    releaseFirst({ items: [BANANA], hasMore: false })
    await flush(); await r.waitForChanges()
    expect(qa(r.root, 'ol.food-results li .name').map(text)).toEqual(['Creamy Peanut Butter'])
  })

  it('the kind segment re-queries with the kind', async () => {
    const store = await fakeStore()
    const r = await mount(store)
    await search(r, 'peanut')
    seg(r.root, 'product')
    await flush(); await r.waitForChanges()
    expect(store.search).toHaveBeenLastCalledWith({ q: 'peanut', kind: 'product', page: 1 })
    seg(r.root, 'all')
    await flush()
    expect(store.search).toHaveBeenLastCalledWith({ q: 'peanut', page: 1 })
  })

  it('pick loads the food and offers a serving select only when there is a choice', async () => {
    const store = await fakeStore({ search: vi.fn(async () => ({ items: [JIF, BANANA], hasMore: false })) })
    const r = await mount(store)
    await search(r, 'pb')
    click(qa(r.root, 'ui-button[data-act="pick"]')[0]!)
    await flush(); await r.waitForChanges()
    expect(store.get).toHaveBeenCalledWith('off:00051500241288')
    expect(q(r.root, 'ui-select[name="serving"]')).toBeNull()
    expect(q(r.root, 'ui-button[data-act="add-food"]')).not.toBeNull()

    click(qa(r.root, 'ui-button[data-act="pick"]')[1]!)
    await flush(); await r.waitForChanges()
    const sel = q(r.root, 'ui-select[name="serving"]') as HTMLElement & { options: Array<{ value: string; label: string }>; value: string }
    expect(sel.options).toHaveLength(9)
    expect(sel.options[1]).toEqual({ value: 'portion:1', label: 'cup, sliced (150 g)' })
    expect(sel.value).toBe('portion:0')
    // only one row is expanded at a time
    expect(qa(r.root, 'ui-button[data-act="add-food"]')).toHaveLength(1)
  })

  it('add-food copies with the chosen serving and emits picked; cancel-food collapses', async () => {
    const store = await fakeStore()
    const r = await mount(store)
    const picked = vi.fn()
    r.root.addEventListener('picked', (e) => picked((e as CustomEvent).detail))
    await search(r, 'banana')
    click(qa(r.root, 'ui-button[data-act="pick"]')[0]!)
    await flush(); await r.waitForChanges()
    q(r.root, 'ui-select[name="serving"]')!.dispatchEvent(new CustomEvent('uiChange', { detail: { value: 'portion:1' }, bubbles: true, composed: true }))
    click(q(r.root, 'ui-button[data-act="add-food"]')!)
    await flush(); await r.waitForChanges()
    expect(store.copyToCatalog).toHaveBeenCalledWith(banana, 'portion:1', { consumables: catalog.consumables, consumableProducts: catalog.consumableProducts })
    expect(picked).toHaveBeenCalledWith({ consumableId: 'c-1', name: 'Bananas, raw (cup, sliced)', reused: false })
    expect(q(r.root, 'ui-button[data-act="add-food"]')).toBeNull()

    click(qa(r.root, 'ui-button[data-act="pick"]')[0]!)
    await flush(); await r.waitForChanges()
    click(q(r.root, 'ui-button[data-act="cancel-food"]')!)
    await flush(); await r.waitForChanges()
    expect(q(r.root, 'ui-button[data-act="add-food"]')).toBeNull()
  })

  it('more appends the next page', async () => {
    const more = vi.fn()
      .mockImplementationOnce(async () => ({ items: [BANANA], hasMore: true }))
      .mockImplementationOnce(async () => ({ items: [JIF], hasMore: false }))
    const r = await mount(await fakeStore({ search: more }))
    await search(r, 'b2')
    click(q(r.root, 'ui-button[data-act="more"]')!)
    await flush(); await r.waitForChanges()
    expect(more).toHaveBeenLastCalledWith({ q: 'b2', page: 2 })
    expect(qa(r.root, 'ol.food-results li .name').map(text)).toEqual(['Bananas, raw', 'Creamy Peanut Butter'])
    expect(q(r.root, 'ui-button[data-act="more"]')).toBeNull()
  })

  it('renders the empty and error states', async () => {
    const r = await mount(await fakeStore({ search: vi.fn(async () => ({ items: [], hasMore: false })) }))
    await search(r, 'zzz')
    expect(text(q(r.root, '[data-role="food-empty"]'))).toContain('zzz')

    const e = await mount(await fakeStore({ search: vi.fn(async () => { throw new Error('server error (503)') }) }))
    await search(e, 'banana')
    expect(text(q(e.root, '[data-role="food-error"]'))).not.toBe('')
    expect(q(e.root, '[data-role="food-empty"]')).toBeNull()
  })

  it('the attribution footer shows both sources and links the release', async () => {
    const r = await mount(await fakeStore())
    const footer = q(r.root, '[data-role="food-attribution"]')!
    expect(text(footer)).toContain('Contains data from Open Food Facts (https://openfoodfacts.org), ODbL 1.0.')
    expect(text(footer)).toContain('Source: USDA FoodData Central.')
    const link = footer.querySelector('a')!
    expect(link.getAttribute('href')).toBe('https://github.com/hynding/oyl-data/releases/tag/v2026.11.18')
    expect(text(link)).toBe('Food database v2026.11.18')
  })

  it('never renders a <details> or a submit button (the meal form and the e2e helpers rely on that)', async () => {
    const r = await mount(await fakeStore())
    await search(r, 'banana')
    click(qa(r.root, 'ui-button[data-act="pick"]')[0]!)
    await flush(); await r.waitForChanges()
    expect(qa(r.root, 'details')).toHaveLength(0)
    expect(qa(r.root, 'ui-button[type="submit"], button[type="submit"]')).toHaveLength(0)
  })
})
