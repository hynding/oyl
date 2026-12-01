import { describe, expect, it } from 'vitest'
import { navRoutesCovered } from './routes.js'

describe('routes', () => {
  it('names every nav item (journal, planner, nutrition, training, finance, goals, vault, insights, status) plus the auth pages and profile', () => {
    const keys = ['status', 'login', 'register', 'journal', 'planner', 'nutrition', 'training', 'finance', 'goals', 'vault', 'insights', 'profile']
    const routes = Object.fromEntries(keys.map((k) => [k, () => document.createElement('div')]))
    expect(navRoutesCovered(routes)).toEqual([])
    expect(navRoutesCovered({ status: routes.status })).toEqual(['journal', 'planner', 'nutrition', 'training', 'finance', 'goals', 'vault', 'insights'])
  })
})
