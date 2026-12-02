import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getByBarcode, getFood, openOylData, parseSearchParams, search, type OylDataHandle } from '../src/utils/oyl-data'

/**
 * The same queries against the real pinned release, when it has been fetched (`pnpm oyl-data:fetch`).
 * Skipped in CI and on fresh checkouts; run it after bumping the pin to catch drift.
 */
const REAL = resolve(__dirname, '..', '..', '..', '.cache', 'oyl-data', 'current', 'oyl-data.sqlite')

describe.skipIf(!existsSync(REAL))('oyl-data access layer on the real release', () => {
  let h: OylDataHandle
  beforeAll(() => {
    const res = openOylData(REAL)
    if (!res.ok) throw new Error(res.reason)
    h = res.handle
  })
  afterAll(() => h?.db.close())

  const q = (query: Record<string, unknown>) => {
    const p = parseSearchParams(query)
    if (!p.ok) throw new Error(p.error)
    return search(h.db, p.value)
  }

  it('reports the pinned release with real counts', () => {
    expect(h.status.release).toMatch(/^v\d{4}\.\d{2}\.\d{2}$/)
    expect(h.status.counts.products).toBeGreaterThan(10_000)
    expect(h.status.counts.generic).toBeGreaterThan(10_000)
  })

  it('"banana" ranks generic bananas first, pages, and stays fast', () => {
    // Time a warm query: the first read of the 84 MB file pulls pages off disk, and in the full
    // suite ~30 Strapi boots compete for it — the bound is for the query, not the page cache.
    q({ q: 'apple' })
    const t = performance.now()
    const res = q({ q: 'banana' })
    expect(performance.now() - t).toBeLessThan(200)
    expect(res.items).toHaveLength(20)
    expect(res.hasMore).toBe(true)
    expect(res.items[0]!.kind).toBe('generic')
    expect(res.items.map((i) => i.id)).toContain('fdc:173944')
  })

  it('"peanut butt" finds Jif creamy among products, filtered by kind', () => {
    const res = q({ q: 'jif peanut butt', kind: 'product', pageSize: '50' })
    expect(res.items.every((i) => i.kind === 'product')).toBe(true)
    expect(res.items.map((i) => i.id)).toContain('off:00051500241288')
  })

  it('category=produce returns only produce descendants', () => {
    const res = q({ q: 'apple', category: 'produce', pageSize: '50' })
    expect(res.items.length).toBeGreaterThan(0)
    for (const item of res.items) {
      const cats = getFood(h.db, item.id)!.categories
      expect(cats.some((c) => ['produce', 'fruit', 'vegetable', 'produce_other'].includes(c)), `${item.id} ${cats}`).toBe(true)
    }
  })

  it('barcode forms and the fixture foods resolve identically to the fixture', () => {
    expect(q({ q: '051500241288' }).items.map((i) => i.id)).toEqual(['off:00051500241288'])
    expect(getByBarcode(h.db, '0051500241288')?.name).toBe('Creamy Peanut Butter')
    expect(getFood(h.db, 'fdc:173944')?.portions).toHaveLength(8)
  })

  it('the fixture path agrees: the D6 foods are the same in fixture and release', () => {
    // fixture rows are copied verbatim (Task 2), so a pin bump that changes them shows up here first
    const fixture = openOylData(join(__dirname, '..', '.tmp', 'oyl-data-fixture', 'current', 'oyl-data.sqlite'))
    if (!fixture.ok) return // fixture not built in this checkout; the fixture test covers it
    try {
      for (const id of ['fdc:173944', 'off:00051500241288', 'off:00000008770000']) {
        expect(getFood(h.db, id), id).toEqual(getFood(fixture.handle.db, id))
      }
    } finally {
      fixture.handle.db.close()
    }
  })
})
