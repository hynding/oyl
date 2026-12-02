import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
// @ts-expect-error — plain .mjs build script, no type declarations
import { buildOylDataFixture } from '../scripts/build-oyl-data-fixture.mjs'
import { SEED_NUTRIENTS } from '@oyl/all-of-oyl'
import {
  SUPPORTED_SCHEMA, getByBarcode, getFood, getOylData, openOylData, parseSearchParams, resetOylData, search, toMatchExpression,
  type OylDataHandle,
} from '../src/utils/oyl-data'

/** Pure functions over a read-only better-sqlite3 handle — no Strapi boot; the fixture DB from Task 2. */
let dir: string
let fixture: string
let h: OylDataHandle

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'oyl-data-util-'))
  fixture = buildOylDataFixture(join(dir, 'fixture', 'oyl-data.sqlite'))
  const opened = openOylData(fixture)
  if (!opened.ok) throw new Error(opened.reason)
  h = opened.handle
})
afterAll(() => {
  h?.db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('toMatchExpression', () => {
  it('lowercases, quotes every token and prefix-matches the last, over name/brand/description only', () => {
    expect(toMatchExpression('Peanut  Butt')).toBe('{name brand description}: "peanut" "butt"*')
  })
  it('strips punctuation and quotes (no FTS syntax can get through)', () => {
    expect(toMatchExpression(`"Jif" peanut-butter* OR (x)`)).toBe('{name brand description}: "jif" "peanut" "butter" "or" "x"*')
    expect(toMatchExpression('café crème')).toBe('{name brand description}: "café" "crème"*')
  })
  it('keeps at most 8 tokens', () => {
    expect(toMatchExpression('a b c d e f g h i')).toBe('{name brand description}: "a" "b" "c" "d" "e" "f" "g" "h"*')
  })
  it('gives null when nothing searchable is left', () => {
    expect(toMatchExpression(' -- ** "" ')).toBeNull()
  })
})

describe('parseSearchParams', () => {
  it('trims q and applies the D2 defaults', () => {
    expect(parseSearchParams({ q: '  banana ' })).toEqual({ ok: true, value: { q: 'banana', page: 1, pageSize: 20 } })
  })
  it('accepts kind, category, page and pageSize within their caps', () => {
    expect(parseSearchParams({ q: 'pb', kind: 'product', category: 'nuts_seeds', page: '10', pageSize: '50' })).toEqual({
      ok: true, value: { q: 'pb', kind: 'product', category: 'nuts_seeds', page: 10, pageSize: 50 },
    })
  })
  it.each([
    [{}, 'q'],
    [{ q: 'a' }, 'q'],
    [{ q: ' a ' }, 'q'],
    [{ q: 'x'.repeat(101) }, 'q'],
    [{ q: ['ab', 'cd'] }, 'q'],
    [{ q: 'ab', kind: 'meal' }, 'kind'],
    [{ q: 'ab', category: 'Fruit; DROP' }, 'category'],
    [{ q: 'ab', page: '0' }, 'page'],
    [{ q: 'ab', page: '11' }, 'page'],
    [{ q: 'ab', page: '1.5' }, 'page'],
    [{ q: 'ab', pageSize: '51' }, 'pageSize'],
    [{ q: 'ab', pageSize: 'ten' }, 'pageSize'],
  ])('rejects %j naming %s', (query, field) => {
    const res = parseSearchParams(query as Record<string, unknown>)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain(field)
  })
})

describe('openOylData', () => {
  it('a missing file is unavailable, with a reason for the log', () => {
    const res = openOylData(join(dir, 'nope.sqlite'))
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.reason).toMatch(/nope\.sqlite/)
  })

  const variant = (name: string, sql: string) => {
    const p = join(dir, `${name}.sqlite`)
    copyFileSync(fixture, p)
    const db = new Database(p)
    db.exec(sql)
    db.close()
    return p
  }
  it.each([
    ['schema-2', "UPDATE meta SET value = '2' WHERE key = 'schema_version'", /schema_version/],
    ['nutrition-2', `UPDATE meta SET value = '{"nutrition":{"schema_version":2}}' WHERE key = 'domains'`, /nutrition/],
    ['unreleased', "DELETE FROM meta WHERE key = 'release'", /release/],
  ])('%s is unavailable', (name, sql, reason) => {
    const res = openOylData(variant(name, sql))
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.reason).toMatch(reason)
  })

  it('a file that is not an oyl-data DB is unavailable (no throw)', () => {
    const p = join(dir, 'garbage.sqlite')
    copyFileSync(join(resolve(__dirname, 'fixtures', 'oyl-data'), 'fixture.sql'), p)
    expect(openOylData(p).ok).toBe(false)
  })

  it('the fixture is available: read-only, with its release, build time, schema and counts', () => {
    expect(h.status).toEqual({
      available: true, release: 'fixture', builtAt: '2026-11-18T21:09:08.959Z', schemaVersion: 1,
      counts: { products: 4, generic: 2 },
    })
    expect(h.db.readonly).toBe(true)
    expect(() => h.db.exec("INSERT INTO meta VALUES ('x', 'y')")).toThrow()
  })
})

describe('search', () => {
  const q = (query: Record<string, unknown>) => {
    const p = parseSearchParams(query)
    if (!p.ok) throw new Error(p.error)
    return search(h.db, p.value)
  }

  it('"banana" finds the generic food, in the D2 summary shape', () => {
    const res = q({ q: 'banana' })
    expect(res.hasMore).toBe(false)
    expect(res.items[0]).toEqual({
      id: 'fdc:173944', kind: 'generic', name: 'Bananas, raw', basis: '100g', source: 'fdc',
      per100: { energy: expect.any(Number), protein: expect.any(Number), carbohydrate: expect.any(Number), fat: expect.any(Number) },
    })
  })

  it('a product summary carries brand and serving; per100 holds only the four summary nutrients', () => {
    const [jif] = q({ q: 'creamy peanut' }).items
    expect(jif).toMatchObject({
      id: 'off:00051500241288', kind: 'product', name: 'Creamy Peanut Butter', brand: 'Jif', basis: '100g', source: 'off',
      serving: { size: 15, unit: 'g', description: '1 spoon (15 g)' },
    })
    expect(Object.keys(jif!.per100).sort()).toEqual(['carbohydrate', 'energy', 'fat', 'protein'])
  })

  it('a prefix of the last word matches; ingredients do not', () => {
    expect(q({ q: 'peanut butt' }).items.map((i) => i.id).sort()).toEqual(['off:00051500241288', 'off:00051500255377'])
    // "sugar" is only in the Jif ingredients
    expect(q({ q: 'sugar' }).items).toEqual([])
  })

  it('kind filters', () => {
    expect(q({ q: 'peanut', kind: 'generic' }).items).toEqual([])
    expect(q({ q: 'peanut', kind: 'product' }).items).toHaveLength(2)
  })

  it('category matches the category and its descendants (a banana is fruit, under produce)', () => {
    expect(q({ q: 'banana', category: 'produce' }).items.map((i) => i.id)).toEqual(['fdc:173944'])
    expect(q({ q: 'banana', category: 'fruit' }).items.map((i) => i.id)).toEqual(['fdc:173944'])
    expect(q({ q: 'banana', category: 'snacks' }).items).toEqual([])
  })

  it('pages: pageSize 1 sets hasMore, page 2 returns the rest', () => {
    const one = q({ q: 'peanut', pageSize: '1' })
    const two = q({ q: 'peanut', pageSize: '1', page: '2' })
    expect(one.items).toHaveLength(1)
    expect(one.hasMore).toBe(true)
    expect(two.items).toHaveLength(1)
    expect(two.hasMore).toBe(false)
    expect(two.items[0]!.id).not.toBe(one.items[0]!.id)
  })

  it('a barcode-shaped q resolves every scanned form, and misses with []', () => {
    for (const code of ['051500241288', '0051500241288', '00051500241288', '51500241288'.padStart(12, '0')]) {
      expect(q({ q: code }).items.map((i) => i.id), code).toEqual(['off:00051500241288'])
    }
    expect(q({ q: '12345678' })).toEqual({ items: [], hasMore: false })
  })

  it('a query with nothing searchable returns [] instead of failing', () => {
    expect(q({ q: '-- **' })).toEqual({ items: [], hasMore: false })
  })
})

describe('getFood / getByBarcode', () => {
  it('returns the D2 SeedFood shape for a labelled product', () => {
    const jif = getFood(h.db, 'off:00051500241288')!
    expect(jif).toMatchObject({
      id: 'off:00051500241288', kind: 'product', name: 'Creamy Peanut Butter', brand: 'Jif', basis: '100g', source: 'off',
      serving: { size: 15, unit: 'g', description: '1 spoon (15 g)' },
      gtin: '00051500241288', quantity: '16 oz (1 lb) 454 g', netGrams: 453.59, servingsPerContainer: 30.2,
      allergens: ['peanuts', 'soy'],
      categories: ['condiments'],
      sourceRef: { id: '0051500241288', url: 'https://world.openfoodfacts.org/product/0051500241288', modified: '2025-02-04' },
    })
    expect(typeof jif.ingredientsText).toBe('string')
    expect(jif.nutrients['energy']).toEqual({ per100: expect.any(Number), perServing: expect.any(Number) })
    expect('per100' in jif).toBe(false)
    expect(jif.portions).toEqual([])
  })

  it('returns portions and per-100-only nutrients (incl. unmapped ones) for a generic food', () => {
    const banana = getFood(h.db, 'fdc:173944')!
    expect(banana.portions).toHaveLength(8)
    expect(banana.portions[0]).toEqual({ description: expect.any(String), grams: expect.any(Number) })
    expect(banana.nutrients['water']).toEqual({ per100: expect.any(Number) })
    expect(banana.nutrients['caffeine']).toBeDefined()
    expect(banana.allergens).toEqual([])
    expect(banana.categories).toEqual(['fruit'])
    expect(banana.sourceRef).toEqual({ id: '173944', url: 'https://fdc.nal.usda.gov/food-details/173944/nutrients' })
    expect(banana.serving).toBeUndefined()
  })

  it('only `contains` allergens are listed (not traces)', () => {
    expect(getFood(h.db, 'off:00070552502000')!.allergens).toEqual(['gluten', 'soy'])
  })

  it('getByBarcode resolves raw and zero-padded forms', () => {
    expect(getByBarcode(h.db, '051500241288')?.id).toBe('off:00051500241288')
    expect(getByBarcode(h.db, '00051500241288')?.id).toBe('off:00051500241288')
  })

  it('unknown ids and codes give undefined', () => {
    expect(getFood(h.db, 'off:00000000000000')).toBeUndefined()
    expect(getByBarcode(h.db, '12345678')).toBeUndefined()
    expect(getByBarcode(h.db, 'abc')).toBeUndefined()
  })
})

describe('all-of-oyl seed-food inputs stay in step with the fixture', () => {
  it('seed-food.fixtures.json is exactly what getFood serves for the D6 foods', () => {
    const json = JSON.parse(readFileSync(resolve(__dirname, '../../../packages/all-of-oyl/src/nutrition/seed-food.fixtures.json'), 'utf8')) as Record<string, unknown>
    expect(Object.keys(json)).toHaveLength(6)
    for (const [id, food] of Object.entries(json)) expect(getFood(h.db, id), id).toEqual(food)
  })

  it('SEED_NUTRIENTS units are oyl-data\'s units', () => {
    const units = Object.fromEntries(
      (h.db.prepare('SELECT id, unit FROM nutrients').all() as Array<{ id: string; unit: string }>).map((r) => [r.id, r.unit]),
    )
    for (const n of SEED_NUTRIENTS) expect(units[n.id], n.id).toBe(n.unit)
  })
})

describe('SUPPORTED_SCHEMA', () => {
  it('matches the pinned release (scripts/oyl-data/release.env)', () => {
    const env = readFileSync(resolve(__dirname, '..', '..', '..', 'scripts', 'oyl-data', 'release.env'), 'utf8')
    const pinned = Number(/^OYL_DATA_SCHEMA_VERSION=(\d+)$/m.exec(env)?.[1])
    expect(SUPPORTED_SCHEMA).toEqual({ top: pinned, nutrition: pinned })
  })
})

describe('getOylData', () => {
  const fakeStrapi = (path: string) => ({ config: { get: vi.fn(() => path) }, log: { warn: vi.fn() } })

  it('opens the configured file once per process (memoized)', () => {
    resetOylData()
    const s = fakeStrapi(fixture)
    const a = getOylData(s)
    const b = getOylData(s)
    expect(a?.status.available).toBe(true)
    expect(b).toBe(a)
    expect(s.config.get).toHaveBeenCalledWith('oyl-data.sqlite')
    expect(s.log.warn).not.toHaveBeenCalled()
    resetOylData()
  })

  it('unavailable: undefined, and exactly one warning however often it is asked', () => {
    resetOylData()
    const s = fakeStrapi(join(dir, 'missing.sqlite'))
    expect(getOylData(s)).toBeUndefined()
    expect(getOylData(s)).toBeUndefined()
    expect(s.log.warn).toHaveBeenCalledTimes(1)
    expect(String(s.log.warn.mock.calls[0]![0])).toMatch(/oyl-data.*missing\.sqlite/)
    resetOylData()
  })
})
