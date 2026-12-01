import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { boot } from './boot'
import { registerUser } from './helpers'
import { User, strapiRowToShape } from '@oyl/all-of-oyl'

let baseUrl: string
let stop: () => Promise<void>
let jwtA: string
let jwtB: string

beforeAll(async () => {
  ;({ baseUrl, stop } = await boot())
  ;({ jwt: jwtA } = await registerUser(baseUrl, `profileA-${Date.now()}`))
  ;({ jwt: jwtB } = await registerUser(baseUrl, `profileB-${Date.now()}`))
})
afterAll(async () => { await stop?.() })

const h = (jwt?: string) => ({ 'Content-Type': 'application/json', ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) })
const put = (jwt: string, id: string, data: Record<string, unknown>) =>
  fetch(`${baseUrl}/profiles/${id}`, { method: 'PUT', headers: h(jwt), body: JSON.stringify({ data }) })
const list = async (jwt: string) => ((await (await fetch(`${baseUrl}/profiles`, { headers: h(jwt) })).json()) as { data: Record<string, unknown>[] }).data

describe('profile content-type — owner scoping (booted)', () => {
  it('unauthenticated request is rejected (401/403)', async () => {
    expect([401, 403]).toContain((await fetch(`${baseUrl}/profiles`, { headers: h() })).status)
  })

  it('a profile round-trips through User.fromJSON and is visible to its owner only', async () => {
    const user = new User({ displayName: 'Steve', timezone: 'America/Los_Angeles', defaultCurrency: 'USD', units: 'imperial', weightKg: 81.6, heightCm: 180 })
    expect((await put(jwtA, user.id, user.toJSON())).status).toBe(200)
    const rows = await list(jwtA)
    expect(rows).toHaveLength(1)
    expect(User.fromJSON(strapiRowToShape(rows[0])).toJSON()).toEqual(user.toJSON())
    expect(await list(jwtB)).toHaveLength(0)
    expect((await put(jwtB, user.id, { ...user.toJSON(), displayName: 'x' })).status).toBe(404)
  })

  it('a second PUT updates in place (units switch back to metric)', async () => {
    const user = new User({ displayName: 'Two', timezone: 'UTC', defaultCurrency: 'EUR', units: 'imperial' })
    await put(jwtB, user.id, user.toJSON())
    await put(jwtB, user.id, { ...user.toJSON(), units: 'metric' })
    const rows = await list(jwtB)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.units).toBe('metric')
  })

  it('a PUT under a new recordId lands on the existing profile (one per owner)', async () => {
    const { jwt } = await registerUser(baseUrl, `profileC-${Date.now()}`)
    const first = new User({ displayName: 'Phone', timezone: 'UTC', defaultCurrency: 'USD', units: 'metric' })
    const second = new User({ displayName: 'Laptop', timezone: 'America/New_York', defaultCurrency: 'USD', units: 'imperial' })
    expect((await put(jwt, first.id, first.toJSON())).status).toBe(200)
    expect((await put(jwt, second.id, second.toJSON())).status).toBe(200)
    const rows = await list(jwt)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.recordId).toBe(first.id)
    expect(rows[0]!.units).toBe('imperial')
    expect(rows[0]!.timezone).toBe('America/New_York')
  })
})
