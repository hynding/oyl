import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { boot } from './boot'
import { registerUser } from './helpers'

/**
 * /api/food-db/* over the fixture DB (boot points OYL_DATA_SQLITE at it). The golden bodies are the
 * contract camis-php-oyl's overlay is held to (Task 5). Regenerate with UPDATE_GOLDEN=1 — then review.
 */
const GOLDEN = join(__dirname, 'fixtures', 'oyl-data', 'golden')

let baseUrl: string
let stop: () => Promise<void>
let jwt: string

beforeAll(async () => {
  ;({ baseUrl, stop } = await boot())
  ;({ jwt } = await registerUser(baseUrl, `fooddb${Date.now()}`))
})
afterAll(async () => { await stop?.() })

const get = (path: string, token?: string) =>
  fetch(`${baseUrl}/food-db/${path}`, token ? { headers: { Authorization: `Bearer ${token}` } } : {})
const authed = (path: string) => get(path, jwt)

/** Compare a body to its golden file (or write it under UPDATE_GOLDEN=1). */
function golden(name: string, body: unknown) {
  const file = join(GOLDEN, `${name}.json`)
  if (!existsSync(file) && process.env['CI']) throw new Error(`missing golden ${file} — run UPDATE_GOLDEN=1 locally and commit it`)
  if (process.env['UPDATE_GOLDEN'] === '1' || !existsSync(file)) {
    mkdirSync(GOLDEN, { recursive: true })
    writeFileSync(file, JSON.stringify(body, null, 2) + '\n')
  }
  expect(body).toEqual(JSON.parse(readFileSync(file, 'utf8')))
}

describe('GET /food-db/status', () => {
  it('is 200 without a token and with one, describing the fixture release', async () => {
    for (const res of [await get('status'), await authed('status')]) {
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        data: {
          available: true, release: 'fixture', builtAt: '2026-11-18T21:09:08.959Z', schemaVersion: 1,
          counts: { products: 4, generic: 2 },
        },
      })
    }
  })
})

describe('auth', () => {
  it.each(['search?q=banana', 'foods/fdc%3A173944', 'barcodes/051500241288'])('%s needs a JWT', async (path) => {
    expect([401, 403]).toContain((await get(path)).status)
  })
})

describe('GET /food-db/search', () => {
  it('banana: summaries + paging meta, cached privately for 5 minutes', async () => {
    const res = await authed('search?q=banana')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, max-age=300')
    const body = await res.json()
    expect(body.meta).toEqual({ page: 1, pageSize: 20, hasMore: false, release: 'fixture' })
    expect(body.data.map((f: { id: string }) => f.id)).toEqual(['fdc:173944'])
    golden('search-banana', body)
  })

  it('a barcode-shaped q resolves through the barcode table (200, one item)', async () => {
    const res = await authed('search?q=051500241288')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data.map((f: { id: string }) => f.id)).toEqual(['off:00051500241288'])
    golden('search-barcode', body)
  })

  it('a barcode miss is 200 with no items, never 404', async () => {
    const res = await authed('search?q=12345678')
    expect(res.status).toBe(200)
    expect((await res.json()).data).toEqual([])
  })

  it('kind, category and paging params apply', async () => {
    const products = await (await authed('search?q=peanut&kind=product&pageSize=1')).json()
    expect(products.data).toHaveLength(1)
    expect(products.meta).toEqual({ page: 1, pageSize: 1, hasMore: true, release: 'fixture' })
    const produce = await (await authed('search?q=banana&category=produce')).json()
    expect(produce.data.map((f: { id: string }) => f.id)).toEqual(['fdc:173944'])
  })

  it.each([
    ['', 'q'],
    ['q=a', 'q'],
    ['q=ab&kind=meal', 'kind'],
    ['q=ab&page=11', 'page'],
    ['q=ab&pageSize=0', 'pageSize'],
    ['q=ab&category=Not%20An%20Id', 'category'],
  ])('?%s is 400 naming %s, in the Strapi error envelope', async (qs, field) => {
    const res = await authed(`search?${qs}`)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.data).toBeNull()
    expect(body.error).toMatchObject({ status: 400, name: 'BadRequestError' })
    expect(body.error.message).toContain(field)
  })
})

describe('GET /food-db/foods/:id', () => {
  it('a URL-encoded product id is 200 with the full SeedFood, cached privately for a day', async () => {
    const res = await authed('foods/off%3A00051500241288')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400')
    const body = await res.json()
    expect(body.data).toMatchObject({ id: 'off:00051500241288', brand: 'Jif', allergens: ['peanuts', 'soy'] })
    golden('food-jif-creamy', body)
  })

  it('a generic food carries its portions', async () => {
    const body = await (await authed('foods/fdc%3A173944')).json()
    expect(body.data.portions).toHaveLength(8)
    golden('food-banana', body)
  })

  it.each(['off%3A00000000000000', 'nope', 'off%3A%27%20OR%201%3D1'])('%s is 404', async (id) => {
    const res = await authed(`foods/${id}`)
    expect(res.status).toBe(404)
    expect((await res.json()).error).toMatchObject({ status: 404, name: 'NotFoundError' })
  })
})

describe('GET /food-db/barcodes/:code', () => {
  it.each(['051500241288', '0051500241288', '00051500241288'])('%s resolves the Jif creamy', async (code) => {
    const res = await authed(`barcodes/${code}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400')
    expect((await res.json()).data.id).toBe('off:00051500241288')
  })

  it('an unknown code is 404; a malformed one is 400', async () => {
    expect((await authed('barcodes/12345678')).status).toBe(404)
    expect((await authed('barcodes/12ab')).status).toBe(400)
    expect((await authed('barcodes/123456789012345')).status).toBe(400)
  })
})
