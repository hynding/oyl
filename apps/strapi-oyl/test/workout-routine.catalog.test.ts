import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { boot } from './boot'
import { registerUser } from './helpers'
import { WorkoutRoutine, strapiRowToShape } from '@oyl/all-of-oyl'

let baseUrl: string
let stop: () => Promise<void>
let jwtAdmin: string
let jwtA: string
let jwtB: string
const saved = process.env['OYL_ADMIN_EMAILS']
const adminName = `wrAdmin-${Date.now()}`

beforeAll(async () => {
  ;({ baseUrl, stop } = await boot())
  ;({ jwt: jwtAdmin } = await registerUser(baseUrl, adminName))
  ;({ jwt: jwtA } = await registerUser(baseUrl, `wrA-${Date.now()}`))
  ;({ jwt: jwtB } = await registerUser(baseUrl, `wrB-${Date.now()}`))
  process.env['OYL_ADMIN_EMAILS'] = `${adminName}@test.dev`
})
afterAll(async () => {
  if (saved === undefined) delete process.env['OYL_ADMIN_EMAILS']
  else process.env['OYL_ADMIN_EMAILS'] = saved
  await stop?.()
})

const h = (jwt?: string) => ({ 'Content-Type': 'application/json', ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) })
const put = (jwt: string, id: string, data: Record<string, unknown>) =>
  fetch(`${baseUrl}/workout-routines/${id}`, { method: 'PUT', headers: h(jwt), body: JSON.stringify({ data }) })
const list = async (jwt: string) => ((await (await fetch(`${baseUrl}/workout-routines`, { headers: h(jwt) })).json()) as { data: Record<string, unknown>[] }).data
const routine = (name: string) => new WorkoutRoutine({
  name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), category: 'strength', description: 'Test routine',
  exercises: [
    { name: 'Squat', sets: 5, target: { kind: 'reps', amount: 5 }, load: 60, restSeconds: 120, progression: { field: 'load', step: 2.5 } },
    { name: 'Plank', sets: 3, target: { kind: 'seconds', amount: 30 } },
  ],
})

describe('workout-routine content-type — catalog visibility (booted)', () => {
  it('unauthenticated request is rejected (401/403)', async () => {
    expect([401, 403]).toContain((await fetch(`${baseUrl}/workout-routines`, { headers: h() })).status)
  })

  it('an admin publishes to the shared library: everyone sees it, and it round-trips through WorkoutRoutine', async () => {
    const r = routine(`Library ${Date.now()}`)
    expect((await put(jwtAdmin, r.id, { ...r.toJSON(), visibility: 'public' })).status).toBe(200)
    const seen = (await list(jwtB)).find((row) => row['recordId'] === r.id)
    expect(seen?.['visibility']).toBe('public')
    expect(WorkoutRoutine.fromJSON(strapiRowToShape(seen!)).exercises).toEqual(r.exercises)
  })

  it('anyone else’s routine is stored private (even when the body says public) and only its creator sees it', async () => {
    const r = routine(`Mine ${Date.now()}`)
    expect((await put(jwtA, r.id, { ...r.toJSON(), visibility: 'public' })).status).toBe(200)
    expect((await list(jwtA)).find((row) => row['recordId'] === r.id)?.['visibility']).toBe('private')
    expect((await list(jwtB)).some((row) => row['recordId'] === r.id)).toBe(false)
  })

  it('a PUT never reaches across creators: B cannot overwrite A’s routine or the library’s', async () => {
    const a = routine(`A only ${Date.now()}`)
    await put(jwtA, a.id, a.toJSON())
    expect((await put(jwtB, a.id, { ...a.toJSON(), name: 'hijack' })).status).toBe(404)
    const lib = routine(`Lib2 ${Date.now()}`)
    await put(jwtAdmin, lib.id, { ...lib.toJSON(), visibility: 'public' })
    expect((await put(jwtB, lib.id, { ...lib.toJSON(), name: 'hijack' })).status).toBe(404)
    expect((await fetch(`${baseUrl}/workout-routines/${lib.id}`, { method: 'DELETE', headers: h(jwtB) })).status).toBe(404)
  })

  it('any admin may update a public library row (re-publishing from another admin account)', async () => {
    const { jwt: jwtAdmin2 } = await registerUser(baseUrl, `wrAdmin2-${Date.now()}`)
    process.env['OYL_ADMIN_EMAILS'] = '@test.dev'
    try {
      const lib = routine(`Shared ${Date.now()}`)
      expect((await put(jwtAdmin, lib.id, { ...lib.toJSON(), visibility: 'public' })).status).toBe(200)
      expect((await put(jwtAdmin2, lib.id, { ...lib.toJSON(), description: 'Updated', visibility: 'public' })).status).toBe(200)
      expect((await list(jwtB)).find((row) => row['recordId'] === lib.id)?.['description']).toBe('Updated')
    } finally {
      process.env['OYL_ADMIN_EMAILS'] = `${adminName}@test.dev`
    }
  })
})
