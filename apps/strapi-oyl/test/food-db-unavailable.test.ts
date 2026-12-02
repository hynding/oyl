import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { boot } from './boot'
import { registerUser } from './helpers'
import { golden } from './golden'

/** No food database: Strapi still boots, status says unavailable (never why), data endpoints 503. */
let baseUrl: string
let stop: () => Promise<void>
let jwt: string

beforeAll(async () => {
  process.env['OYL_DATA_SQLITE'] = '/nonexistent/oyl-data.sqlite'
  ;({ baseUrl, stop } = await boot())
  ;({ jwt } = await registerUser(baseUrl, `fooddbOff${Date.now()}`))
})
afterAll(async () => {
  delete process.env['OYL_DATA_SQLITE']
  await stop?.()
})

const authed = (path: string) => fetch(`${baseUrl}/food-db/${path}`, { headers: { Authorization: `Bearer ${jwt}` } })

describe('food-db with no database', () => {
  it('status is 200 { available: false } — with or without a token, no reason leaked', async () => {
    for (const res of [await fetch(`${baseUrl}/food-db/status`), await authed('status')]) {
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({ data: { available: false } })
      golden('status-unavailable', body)
    }
  })

  it.each(['search?q=banana', 'foods/fdc%3A173944', 'barcodes/051500241288'])('%s is 503 in the Strapi error envelope', async (path) => {
    const res = await authed(path)
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.data).toBeNull()
    expect(body.error).toMatchObject({ status: 503 })
    expect(JSON.stringify(body)).not.toContain('nonexistent')
    golden('error-503', body)
  })

  it('still validates params first (a bad request is 400 either way)', async () => {
    expect((await authed('search?q=a')).status).toBe(400)
  })
})
