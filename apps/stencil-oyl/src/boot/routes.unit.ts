import { describe, expect, it } from 'vitest'
import { buildRoutes, navRoutesCovered } from './routes.js'
import type { App } from './types.js'

describe('routes', () => {
  it('names every nav item (journal, planner, nutrition, training, finance, goals, vault, insights, status) plus the auth pages and profile', () => {
    const keys = ['status', 'login', 'register', 'journal', 'planner', 'nutrition', 'training', 'finance', 'goals', 'vault', 'insights', 'profile']
    const routes = Object.fromEntries(keys.map((k) => [k, () => document.createElement('div')]))
    expect(navRoutesCovered(routes)).toEqual([])
    expect(navRoutesCovered({ status: routes.status })).toEqual(['journal', 'planner', 'nutrition', 'training', 'finance', 'goals', 'vault', 'insights'])
  })

  it('the nutrition screen gets the food search', () => {
    const foodSearch = { availability: { get: () => ({ available: false }) } }
    const ds = { journal: {}, consumables: {}, consumableProducts: {}, planner: {}, mealTemplates: {} }
    const app = { dataState: ds, profileStore: { profile: { get: () => undefined } }, tz: 'UTC', foodSearch } as unknown as App
    const doc = { createElement: () => ({}) } as unknown as Document
    const el = buildRoutes(app, doc).nutrition!() as unknown as { foodSearch: unknown; consumables: unknown }
    expect(el.foodSearch).toBe(foodSearch)
    expect(el.consumables).toBe(ds.consumables)
  })
})
