import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { boot } from './boot'
import { registerUser } from './helpers'
import { Id, MealTemplate, strapiRowToShape } from '@oyl/all-of-oyl'

let baseUrl: string
let stop: () => Promise<void>
let jwtAdmin: string
let jwtA: string
let jwtB: string
const saved = process.env['OYL_ADMIN_EMAILS']
const adminName = `mtAdmin-${Date.now()}`

beforeAll(async () => {
  ;({ baseUrl, stop } = await boot())
  ;({ jwt: jwtAdmin } = await registerUser(baseUrl, adminName))
  ;({ jwt: jwtA } = await registerUser(baseUrl, `mtA-${Date.now()}`))
  ;({ jwt: jwtB } = await registerUser(baseUrl, `mtB-${Date.now()}`))
  process.env['OYL_ADMIN_EMAILS'] = `${adminName}@test.dev`
})
afterAll(async () => {
  if (saved === undefined) delete process.env['OYL_ADMIN_EMAILS']
  else process.env['OYL_ADMIN_EMAILS'] = saved
  await stop?.()
})

const h = (jwt?: string) => ({ 'Content-Type': 'application/json', ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) })
const put = (jwt: string, id: string, data: Record<string, unknown>) =>
  fetch(`${baseUrl}/meal-templates/${id}`, { method: 'PUT', headers: h(jwt), body: JSON.stringify({ data }) })
const list = async (jwt: string) => ((await (await fetch(`${baseUrl}/meal-templates`, { headers: h(jwt) })).json()) as { data: Record<string, unknown>[] }).data
const template = (name: string) => new MealTemplate({
  name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), mealType: 'breakfast', notes: 'Test meal',
  items: [
    { consumableId: Id.of('5a17f000-0000-4000-8000-000000000001'), servings: 1 },
    { consumableId: Id.of('5a17f000-0000-4000-8000-000000000002'), servings: 0.5 },
  ],
})

describe('meal-template content-type — catalog visibility (booted)', () => {
  it('unauthenticated request is rejected (401/403)', async () => {
    expect([401, 403]).toContain((await fetch(`${baseUrl}/meal-templates`, { headers: h() })).status)
  })

  it('an admin publishes to the shared library: everyone sees it, and it round-trips through MealTemplate', async () => {
    const r = template(`Library ${Date.now()}`)
    expect((await put(jwtAdmin, r.id, { ...r.toJSON(), visibility: 'public' })).status).toBe(200)
    const seen = (await list(jwtB)).find((row) => row['recordId'] === r.id)
    expect(seen?.['visibility']).toBe('public')
    expect(MealTemplate.fromJSON(strapiRowToShape(seen!)).items).toEqual(r.items)
  })

  it('anyone else’s template is stored private (even when the body says public) and only its creator sees it', async () => {
    const r = template(`Mine ${Date.now()}`)
    expect((await put(jwtA, r.id, { ...r.toJSON(), visibility: 'public' })).status).toBe(200)
    expect((await list(jwtA)).find((row) => row['recordId'] === r.id)?.['visibility']).toBe('private')
    expect((await list(jwtB)).some((row) => row['recordId'] === r.id)).toBe(false)
  })

  it('a PUT never reaches across creators: B cannot overwrite A’s template or the library’s', async () => {
    const a = template(`A only ${Date.now()}`)
    await put(jwtA, a.id, a.toJSON())
    expect((await put(jwtB, a.id, { ...a.toJSON(), name: 'hijack' })).status).toBe(404)
    const lib = template(`Lib2 ${Date.now()}`)
    await put(jwtAdmin, lib.id, { ...lib.toJSON(), visibility: 'public' })
    expect((await put(jwtB, lib.id, { ...lib.toJSON(), name: 'hijack' })).status).toBe(404)
    expect((await fetch(`${baseUrl}/meal-templates/${lib.id}`, { method: 'DELETE', headers: h(jwtB) })).status).toBe(404)
  })

  it('any admin may update a public library row (re-publishing from another admin account)', async () => {
    const { jwt: jwtAdmin2 } = await registerUser(baseUrl, `mtAdmin2-${Date.now()}`)
    process.env['OYL_ADMIN_EMAILS'] = '@test.dev'
    try {
      const lib = template(`Shared ${Date.now()}`)
      expect((await put(jwtAdmin, lib.id, { ...lib.toJSON(), visibility: 'public' })).status).toBe(200)
      expect((await put(jwtAdmin2, lib.id, { ...lib.toJSON(), notes: 'Updated', visibility: 'public' })).status).toBe(200)
      expect((await list(jwtB)).find((row) => row['recordId'] === lib.id)?.['notes']).toBe('Updated')
    } finally {
      process.env['OYL_ADMIN_EMAILS'] = `${adminName}@test.dev`
    }
  })
})
