import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { boot } from './boot'
import { registerUser } from './helpers'
import { Appointment, Cadence, DayKey, Id, PlannedMeal, Task, revivePlan, strapiRowToShape } from '@oyl/all-of-oyl'

let baseUrl: string
let stop: () => Promise<void>
let jwtA: string
let jwtB: string

beforeAll(async () => {
  ;({ baseUrl, stop } = await boot())
  ;({ jwt: jwtA } = await registerUser(baseUrl, `planA-${Date.now()}`))
  ;({ jwt: jwtB } = await registerUser(baseUrl, `planB-${Date.now()}`))
})
afterAll(async () => { await stop?.() })

const h = (jwt?: string) => ({ 'Content-Type': 'application/json', ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) })

// Writes go via PUT /plans/<recordId> — exactly what the outbox flusher sends (the toJSON shape).
const putPlan = (jwt: string, recordId: string, data: Record<string, unknown>) =>
  fetch(`${baseUrl}/plans/${recordId}`, { method: 'PUT', headers: h(jwt), body: JSON.stringify({ data }) })

const getPlan = async (jwt: string, recordId: string) => {
  const res = await fetch(`${baseUrl}/plans/${recordId}`, { headers: h(jwt) })
  return { status: res.status, row: res.status === 200 ? ((await res.json()) as { data: Record<string, unknown> }).data : undefined }
}

const list = async (jwt: string) => ((await (await fetch(`${baseUrl}/plans`, { headers: h(jwt) })).json()) as { data: Array<{ recordId: string }> }).data

describe('plan content-type — owner scoping (booted)', () => {
  it('unauthenticated request is rejected (401/403)', async () => {
    const res = await fetch(`${baseUrl}/plans`, { headers: h() })
    expect([401, 403]).toContain(res.status)
  })

  it('PUT creates; A sees it, B does not; B cannot overwrite or delete it', async () => {
    const task = new Task({ title: 'Stretch', due: DayKey.of('2026-12-01') })
    expect((await putPlan(jwtA, task.id, task.toJSON())).status).toBe(200)
    expect((await list(jwtA)).some((r) => r.recordId === task.id)).toBe(true)
    expect((await list(jwtB)).some((r) => r.recordId === task.id)).toBe(false)

    expect((await putPlan(jwtB, task.id, { ...task.toJSON(), title: 'hijack' })).status).toBe(404)
    expect((await fetch(`${baseUrl}/plans/${task.id}`, { method: 'DELETE', headers: h(jwtB) })).status).toBe(404)
    expect((await getPlan(jwtA, task.id)).row?.title).toBe('Stretch')
  })

  it('a second PUT upserts one row (status change persists)', async () => {
    const task = new Task({ title: 'Water plants', due: DayKey.of('2026-12-01') })
    await putPlan(jwtA, task.id, task.toJSON())
    task.complete(DayKey.of('2026-12-02'))
    expect((await putPlan(jwtA, task.id, task.toJSON())).status).toBe(200)
    expect((await list(jwtA)).filter((r) => r.recordId === task.id)).toHaveLength(1)
    const back = revivePlan(strapiRowToShape((await getPlan(jwtA, task.id)).row)) as Task
    expect(back.status).toBe('done')
    expect(back.completedOn?.value).toBe('2026-12-02')
  })

  it('every plan kind round-trips through revivePlan', async () => {
    const task = new Task({ title: 'Mow', due: DayKey.of('2026-12-03'), cadence: Cadence.of(2, 'weeks') })
    const appt = new Appointment({ title: 'Dentist', startsAt: new Date('2026-12-04T15:30:00.000Z'), durationMinutes: 45, tz: 'UTC' })
    const meal = new PlannedMeal({ title: 'Oats', day: DayKey.of('2026-12-05'), consumableId: Id.create(), servings: 1.5 })
    for (const plan of [task, appt, meal]) {
      expect((await putPlan(jwtA, plan.id, plan.toJSON())).status).toBe(200)
      const back = revivePlan(strapiRowToShape((await getPlan(jwtA, plan.id)).row))
      expect(back.toJSON()).toEqual(plan.toJSON())
    }
  })

  it('DELETE by the owner removes the row', async () => {
    const task = new Task({ title: 'Temp' })
    await putPlan(jwtA, task.id, task.toJSON())
    expect((await fetch(`${baseUrl}/plans/${task.id}`, { method: 'DELETE', headers: h(jwtA) })).status).toBe(204)
    expect((await getPlan(jwtA, task.id)).status).toBe(404)
  })
})
