import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { boot } from './boot'
import { registerUser } from './helpers'
import { Cadence, Contact, DayKey, Document, GiftIdea, Id, Money, Possession, Subscription, strapiRowToShape } from '@oyl/all-of-oyl'

let baseUrl: string
let stop: () => Promise<void>
let jwtA: string
let jwtB: string

beforeAll(async () => {
  ;({ baseUrl, stop } = await boot())
  ;({ jwt: jwtA } = await registerUser(baseUrl, `vaultA-${Date.now()}`))
  ;({ jwt: jwtB } = await registerUser(baseUrl, `vaultB-${Date.now()}`))
})
afterAll(async () => { await stop?.() })

const h = (jwt?: string) => ({ 'Content-Type': 'application/json', ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) })
const put = (jwt: string, path: string, recordId: string, data: Record<string, unknown>) =>
  fetch(`${baseUrl}/${path}/${recordId}`, { method: 'PUT', headers: h(jwt), body: JSON.stringify({ data }) })
const get = async (jwt: string, path: string, recordId: string) => {
  const res = await fetch(`${baseUrl}/${path}/${recordId}`, { headers: h(jwt) })
  return { status: res.status, row: res.status === 200 ? ((await res.json()) as { data: Record<string, unknown> }).data : undefined }
}
const list = async (jwt: string, path: string) =>
  ((await (await fetch(`${baseUrl}/${path}`, { headers: h(jwt) })).json()) as { data: Array<{ recordId: string }> }).data

// Each vault collection: its REST path (the client's PATH_BY_COLLECTION), a sample, and its codec.
const contactId = Id.create()
const CASES = [
  { path: 'vault-documents', make: () => new Document({ name: 'Passport', kind: 'passport', expiresOn: DayKey.of('2027-03-01') }), revive: Document.fromJSON },
  { path: 'possessions', make: () => new Possession({ name: 'Laptop', location: 'Desk', warrantyUntil: DayKey.of('2027-01-01'), purchasePrice: Money.usd(99999), purchasedOn: DayKey.of('2026-01-01') }), revive: Possession.fromJSON },
  { path: 'subscriptions', make: () => new Subscription({ name: 'Gym', amount: Money.usd(4000), cadence: Cadence.of(1, 'months'), anchor: DayKey.of('2026-01-01'), renewedThrough: DayKey.of('2026-04-01'), category: 'fitness' }), revive: Subscription.fromJSON },
  { path: 'contacts', make: () => new Contact({ name: 'Sam', lastContactedOn: DayKey.of('2026-11-01'), occasions: [{ name: 'Birthday', anchor: DayKey.of('1990-05-04'), cadence: Cadence.of(1, 'years') }] }), revive: Contact.fromJSON },
  { path: 'gift-ideas', make: () => new GiftIdea({ text: 'A good book', contactId }), revive: GiftIdea.fromJSON },
] as const

describe.each(CASES)('$path — owner scoping (booted)', ({ path, make, revive }) => {
  it('unauthenticated request is rejected (401/403)', async () => {
    expect([401, 403]).toContain((await fetch(`${baseUrl}/${path}`, { headers: h() })).status)
  })

  it('PUT creates and round-trips through the codec; B cannot see, overwrite or delete it', async () => {
    const item = make()
    expect((await put(jwtA, path, item.id, item.toJSON())).status).toBe(200)
    const back = (revive as (s: unknown) => { toJSON(): unknown })(strapiRowToShape((await get(jwtA, path, item.id)).row))
    expect(back.toJSON()).toEqual(item.toJSON())
    expect((await list(jwtB, path)).some((r) => r.recordId === item.id)).toBe(false)
    expect((await put(jwtB, path, item.id, item.toJSON())).status).toBe(404)
    expect((await fetch(`${baseUrl}/${path}/${item.id}`, { method: 'DELETE', headers: h(jwtB) })).status).toBe(404)
    expect((await get(jwtA, path, item.id)).status).toBe(200)
  })

  it('a second PUT upserts one row; DELETE by the owner removes it', async () => {
    const item = make()
    await put(jwtA, path, item.id, item.toJSON())
    expect((await put(jwtA, path, item.id, item.toJSON())).status).toBe(200)
    expect((await list(jwtA, path)).filter((r) => r.recordId === item.id)).toHaveLength(1)
    expect((await fetch(`${baseUrl}/${path}/${item.id}`, { method: 'DELETE', headers: h(jwtA) })).status).toBe(204)
    expect((await get(jwtA, path, item.id)).status).toBe(404)
  })
})
