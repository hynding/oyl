import { describe, expect, it, vi } from 'vitest'
import type { ApiClient } from '../../core/api-client.js'
import { Consumable } from '../../nutrition/consumable.js'
import { ConsumableProduct } from '../../nutrition/consumable-product.js'
import type { SeedFood } from '../../nutrition/seed-food.js'
import FIXTURE from '../../nutrition/seed-food.fixtures.json' with { type: 'json' }
import { createFoodSearchStore } from './food-search.js'

const FOODS = FIXTURE as unknown as Record<string, SeedFood>
const banana = FOODS['fdc:173944']!
const jif = FOODS['off:00051500241288']!
const BASE = 'http://api.test/api'
const STATUS = { available: true, release: 'v2026.11.18', builtAt: '2026-11-18T21:09:08.959Z', schemaVersion: 1, counts: { products: 4, generic: 2 } }

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    find: vi.fn(async () => ({ data: [], meta: { page: 1, pageSize: 20, hasMore: false, release: 'v2026.11.18' } })),
    findOne: vi.fn(async () => undefined),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    bootstrap: vi.fn(),
    ...overrides,
  }
}

const statusFetch = (status: number, body: unknown = { data: STATUS }) =>
  vi.fn(async () => ({ status, ok: status < 300, json: async () => body })) as never

/** The catalog stores' slice copyToCatalog uses: all() + persist-first add(). */
function fakeCatalog(consumables: Consumable[] = [], products: ConsumableProduct[] = []) {
  const order: string[] = []
  return {
    order,
    consumables: {
      all: () => [...consumables],
      add: vi.fn(async (c: Consumable) => { order.push(`consumable:${c.name}`); consumables.push(c); return c }),
    },
    consumableProducts: {
      all: () => [...products],
      add: vi.fn(async (p: ConsumableProduct) => { order.push(`product:${p.name}`); products.push(p); return p }),
    },
  }
}

async function probed() {
  const store = createFoodSearchStore({ api: fakeApi(), baseUrl: BASE, fetch: statusFetch(200) })
  await store.probe()
  return store
}

describe('food-search store — availability', () => {
  it('starts unavailable; probe() adopts the status from a 200 (public route, plain fetch)', async () => {
    const fetch = statusFetch(200)
    const store = createFoodSearchStore({ api: fakeApi(), baseUrl: BASE, fetch })
    expect(store.availability.get()).toEqual({ available: false })
    await store.probe()
    expect(store.availability.get()).toEqual(STATUS)
    expect(fetch).toHaveBeenCalledWith(`${BASE}/food-db/status`)
  })

  it('a non-200, an unavailable answer, a bad body or a network error leaves it unavailable without throwing', async () => {
    for (const fetch of [
      statusFetch(500),
      statusFetch(200, { data: { available: false } }),
      statusFetch(200, { nope: true }),
      vi.fn(async () => { throw new Error('offline') }) as never,
    ]) {
      const store = createFoodSearchStore({ api: fakeApi(), baseUrl: BASE, fetch })
      await expect(store.probe()).resolves.toBeUndefined()
      expect(store.availability.get()).toEqual({ available: false })
    }
  })
})

describe('food-search store — reads', () => {
  it('search sends q/kind/page/pageSize and returns items + hasMore', async () => {
    const find = vi.fn(async () => ({ data: [{ id: 'fdc:173944', name: 'Bananas, raw' }], meta: { page: 2, pageSize: 10, hasMore: true, release: 'x' } }))
    const store = createFoodSearchStore({ api: fakeApi({ find }), baseUrl: BASE, fetch: statusFetch(200) })
    const res = await store.search({ q: 'banana', kind: 'generic', page: 2, pageSize: 10 })
    expect(find).toHaveBeenCalledWith('food-db/search', { q: 'banana', kind: 'generic', page: 2, pageSize: 10 })
    expect(res).toEqual({ items: [{ id: 'fdc:173944', name: 'Bananas, raw' }], hasMore: true })
  })

  it('search omits unset params', async () => {
    const find = vi.fn(async () => ({ data: [], meta: {} }))
    const store = createFoodSearchStore({ api: fakeApi({ find }), baseUrl: BASE, fetch: statusFetch(200) })
    expect(await store.search({ q: 'pb' })).toEqual({ items: [], hasMore: false })
    expect(find).toHaveBeenCalledWith('food-db/search', { q: 'pb' })
  })

  it('get URL-encodes the id', async () => {
    const findOne = vi.fn(async () => jif)
    const store = createFoodSearchStore({ api: fakeApi({ findOne }), baseUrl: BASE, fetch: statusFetch(200) })
    expect(await store.get('off:00051500241288')).toBe(jif)
    expect(findOne).toHaveBeenCalledWith('food-db/foods', 'off%3A00051500241288')
  })
})

describe('food-search store — copyToCatalog', () => {
  it('a product: creates the consumable, then the linked product, stamped with the probed release', async () => {
    const store = await probed()
    const cat = fakeCatalog()
    const res = await store.copyToCatalog(jif, 'serving', cat)
    expect(cat.order).toEqual(['consumable:Creamy Peanut Butter — Jif', 'product:Creamy Peanut Butter'])
    const c = cat.consumables.add.mock.calls[0]![0]
    const p = cat.consumableProducts.add.mock.calls[0]![0]
    expect(p.consumableId).toBe(c.id)
    expect(c.sourceRelease).toBe('v2026.11.18')
    expect(p.sourceRelease).toBe('v2026.11.18')
    expect(res).toEqual({ consumableId: c.id, consumableProductId: p.id, name: 'Creamy Peanut Butter — Jif', reused: false })
  })

  it('without a probed release the copy simply has no sourceRelease', async () => {
    const store = createFoodSearchStore({ api: fakeApi(), baseUrl: BASE, fetch: statusFetch(500) })
    const cat = fakeCatalog()
    await store.copyToCatalog(banana, '100g', cat)
    expect(cat.consumables.add.mock.calls[0]![0].sourceRelease).toBeUndefined()
  })

  it('a generic: reuses a copy with the same source and serving; a different portion is a new copy', async () => {
    const store = await probed()
    const cat = fakeCatalog()
    const first = await store.copyToCatalog(banana, 'portion:1', cat)
    expect(first.reused).toBe(false)

    const again = await store.copyToCatalog(banana, 'portion:1', cat)
    expect(again).toEqual({ consumableId: first.consumableId, name: 'Bananas, raw (cup, sliced)', reused: true })
    expect(cat.consumables.add).toHaveBeenCalledTimes(1)

    const other = await store.copyToCatalog(banana, 'portion:2', cat)
    expect(other.reused).toBe(false)
    expect(other.consumableId).not.toBe(first.consumableId)
    expect(cat.consumables.add).toHaveBeenCalledTimes(2)
  })

  it('a product already in the catalog (by sourceId) is reused with its parent', async () => {
    const store = await probed()
    const parent = new Consumable({ name: 'PB — Jif', facts: { calories: 90 } })
    const product = new ConsumableProduct({ consumableId: parent.id, name: 'PB', sourceId: jif.id })
    const cat = fakeCatalog([parent], [product])
    expect(await store.copyToCatalog(jif, 'serving', cat)).toEqual({
      consumableId: parent.id, consumableProductId: product.id, name: 'PB — Jif', reused: true,
    })
    expect(cat.consumables.add).not.toHaveBeenCalled()
    expect(cat.consumableProducts.add).not.toHaveBeenCalled()
  })

  it('a hand-added product with the same UPC is reused too', async () => {
    const store = await probed()
    const parent = new Consumable({ name: 'Jif creamy', facts: { calories: 90 } })
    const product = new ConsumableProduct({ consumableId: parent.id, name: 'Jif', upc: '051500241288' })
    const cat = fakeCatalog([parent], [product])
    const res = await store.copyToCatalog(jif, 'serving', cat)
    expect(res).toMatchObject({ consumableId: parent.id, consumableProductId: product.id, reused: true })
  })

  it('product visible but its parent is not: a consumable copy only (a second product would hit the UPC dedupe)', async () => {
    const store = await probed()
    const product = new ConsumableProduct({ consumableId: new Consumable({ name: 'hidden', facts: {} }).id, name: 'PB', upc: '051500241288' })
    const cat = fakeCatalog([], [product])
    const res = await store.copyToCatalog(jif, 'serving', cat)
    expect(cat.consumables.add).toHaveBeenCalledTimes(1)
    expect(cat.consumableProducts.add).not.toHaveBeenCalled()
    expect(res).toEqual({ consumableId: cat.consumables.add.mock.calls[0]![0].id, name: 'Creamy Peanut Butter — Jif', reused: false })

    // and the next pick reuses that consumable copy instead of making another
    const again = await store.copyToCatalog(jif, 'serving', cat)
    expect(again).toEqual({ consumableId: res.consumableId, name: 'Creamy Peanut Butter — Jif', reused: true })
    expect(cat.consumables.add).toHaveBeenCalledTimes(1)
  })

  it('two clients that copy the same product at once write the same ids (their writes converge)', async () => {
    const [a, b] = [await probed(), await probed()]
    const [catA, catB] = [fakeCatalog(), fakeCatalog()] // neither catalog has the other's copy yet
    const resA = await a.copyToCatalog(jif, 'serving', catA)
    const resB = await b.copyToCatalog(jif, 'serving', catB)
    expect(resB).toEqual(resA)
    expect(catB.consumables.add.mock.calls[0]![0].id).toBe(catA.consumables.add.mock.calls[0]![0].id)
    expect(catB.consumableProducts.add.mock.calls[0]![0].id).toBe(catA.consumableProducts.add.mock.calls[0]![0].id)
  })
})

