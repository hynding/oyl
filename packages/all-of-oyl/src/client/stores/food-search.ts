import type { ApiClient } from '../../core/api-client.js'
import type { Consumable } from '../../nutrition/consumable.js'
import type { ConsumableProduct } from '../../nutrition/consumable-product.js'
import type { ServingSize } from '../../nutrition/nutrients.js'
import { type SeedFood, type SeedFoodSummary, toCatalogRecords } from '../../nutrition/seed-food.js'
import type { FetchFn } from '../ports.js'
import { signal } from '../reactive/signal.js'

export type FoodDbStatus =
  | { available: false }
  | { available: true; release: string; builtAt?: string; schemaVersion?: number; counts?: { products: number; generic: number } }

export interface FoodSearchQuery {
  q: string
  kind?: 'product' | 'generic'
  page?: number
  pageSize?: number
}

/** The catalog-store slices `copyToCatalog` needs (persist-first `add`, the hydrated `all()`). */
export interface CatalogTargets {
  consumables: { all(): readonly Consumable[]; add(c: Consumable): Promise<Consumable> }
  consumableProducts: { all(): readonly ConsumableProduct[]; add(p: ConsumableProduct): Promise<ConsumableProduct> }
}

export interface CopyResult {
  consumableId: string
  consumableProductId?: string
  name: string
  /** true when an existing catalog item was selected instead of writing a new copy */
  reused: boolean
}

/**
 * The oyl-data food database over `/food-db/*`. `probe()` (public route, pre-auth, never
 * throws) decides whether search is offered at all; search/get go through the authed
 * ApiClient; `copyToCatalog` turns a picked food into ordinary catalog records through the
 * stores (so the outbox carries the writes), reusing an existing copy where one is visible.
 */
export function createFoodSearchStore({ api, baseUrl, fetch }: { api: ApiClient; baseUrl: string; fetch: FetchFn }) {
  const availability = signal<FoodDbStatus>({ available: false })
  const root = baseUrl.replace(/\/$/, '')

  return {
    availability,

    async probe(): Promise<void> {
      try {
        const res = await fetch(`${root}/food-db/status`)
        if (!res.ok) return
        const data = ((await res.json()) as { data?: unknown } | null)?.data as Record<string, unknown> | undefined
        if (data?.['available'] === true && typeof data['release'] === 'string') availability.set(data as FoodDbStatus)
      } catch { /* offline or no backend: search simply isn't offered */ }
    },

    async search({ q, kind, page, pageSize }: FoodSearchQuery): Promise<{ items: SeedFoodSummary[]; hasMore: boolean }> {
      const query: Record<string, string | number> = { q }
      if (kind !== undefined) query['kind'] = kind
      if (page !== undefined) query['page'] = page
      if (pageSize !== undefined) query['pageSize'] = pageSize
      const res = await api.find('food-db/search', query)
      return { items: res.data as SeedFoodSummary[], hasMore: (res.meta as { hasMore?: unknown } | undefined)?.hasMore === true }
    },

    async get(id: string): Promise<SeedFood | undefined> {
      return (await api.findOne('food-db/foods', encodeURIComponent(id))) as SeedFood | undefined
    },

    async copyToCatalog(food: SeedFood, servingKey: string, { consumables, consumableProducts }: CatalogTargets): Promise<CopyResult> {
      const status = availability.get()
      const { consumable, product } = toCatalogRecords(food, servingKey, status.available ? status.release : undefined)
      const sameCopy = (c: Consumable) => c.sourceId === food.id && sameServing(c.facts.servingSize, consumable.facts.servingSize)

      if (product !== undefined) {
        const existing = consumableProducts.all().find((p) => p.sourceId === food.id || (product.upc !== undefined && p.upc === product.upc))
        if (existing !== undefined) {
          const parent = consumables.all().find((c) => c.id === existing.consumableId)
          if (parent !== undefined) return { consumableId: parent.id, consumableProductId: existing.id, name: parent.name, reused: true }
          // The product row is shared (UPC dedupe) but its parent isn't visible to us: a second
          // product would just converge on that row server-side, so copy the consumable only.
          const copy = consumables.all().find(sameCopy)
          if (copy !== undefined) return { consumableId: copy.id, name: copy.name, reused: true }
          const saved = await consumables.add(consumable)
          return { consumableId: saved.id, name: saved.name, reused: false }
        }
        const savedConsumable = await consumables.add(consumable)
        const savedProduct = await consumableProducts.add(product)
        return { consumableId: savedConsumable.id, consumableProductId: savedProduct.id, name: savedConsumable.name, reused: false }
      }

      const copy = consumables.all().find(sameCopy)
      if (copy !== undefined) return { consumableId: copy.id, name: copy.name, reused: true }
      const saved = await consumables.add(consumable)
      return { consumableId: saved.id, name: saved.name, reused: false }
    },
  }
}

export type FoodSearchStore = ReturnType<typeof createFoodSearchStore>

function sameServing(a: ServingSize | undefined, b: ServingSize | undefined): boolean {
  return a !== undefined && b !== undefined && a.amount === b.amount && a.unit === b.unit
}
