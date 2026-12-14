import { render, h, describe, it, expect, vi } from '@stencil/vitest'
import { Activity, ActivitySession, DayKey, Note, PlannedWorkout, Quantity, WorkoutRoutine, type Entry, type Plan } from '@oyl/all-of-oyl'
import { formatDayHeading } from '@oyl/all-of-oyl/format'
import { core } from '../../../vitest-setup.js'

const q = (root: HTMLElement, sel: string) => root.shadowRoot!.querySelector(sel)
const qa = (root: HTMLElement, sel: string) => [...root.shadowRoot!.querySelectorAll(sel)]
const flush = () => new Promise((r) => setTimeout(r, 0))
const today = () => DayKey.from(new Date(), 'UTC')
const at = (t: DayKey, h: number) => new Date(`${t.value}T${String(h).padStart(2, '0')}:00:00Z`)

const run = new Activity({ name: 'Run', slug: 'run' })
const routine = new WorkoutRoutine({ name: 'Push day', slug: 'push_day', category: 'strength', exercises: [{ name: 'Bench press', sets: 3, target: { kind: 'reps', amount: 8 }, load: 40, restSeconds: 60 }] }, { visibility: 'public' })

async function stores(entries: Entry[] = [], activities: Activity[] = [run], plans: Plan[] = []) {
  const { signal } = await core()
  const jRev = signal(0)
  const pRev = signal(0)
  const all = [...entries]
  const planned = [...plans]
  return {
    planner: {
      agendaFor: (day: DayKey) => { pRev.get(); return planned.filter((p) => p.status !== 'canceled' && p.due?.equals(day)) },
      canceledOn: (day: DayKey) => { pRev.get(); return planned.filter((p) => p.status === 'canceled' && p.due?.equals(day)) },
      add: vi.fn(async (p: Plan) => { planned.push(p); pRev.set(pRev.get() + 1); return p }),
      complete: vi.fn(async (id: string, on: DayKey, entryId?: string) => { planned.find((p) => p.id === id)!.complete(on, entryId as any); pRev.set(pRev.get() + 1) }),
      remove: vi.fn(async (id: string) => { const i = planned.findIndex((p) => p.id === id); if (i >= 0) planned.splice(i, 1); pRev.set(pRev.get() + 1) }),
      cancel: vi.fn(async (id: string) => { planned.find((p) => p.id === id)!.cancel(); pRev.set(pRev.get() + 1) }),
    },
    routines: { all: () => [routine], save: vi.fn(async (r: WorkoutRoutine) => r), remove: vi.fn(async () => {}) },
    journal: {
      entriesOn: (day: DayKey) => { jRev.get(); return all.filter((e) => DayKey.from(e.occurredAt, 'UTC').equals(day)) },
      add: vi.fn(async (e: Entry) => { all.push(e); jRev.set(jRev.get() + 1); return e }),
      remove: vi.fn(async (id: string) => { const i = all.findIndex((e) => e.id === id); if (i >= 0) all.splice(i, 1); jRev.set(jRev.get() + 1) }),
    },
    activities: { all: () => [...activities], add: vi.fn(async (a: Activity) => a) },
  }
}

describe('oyl-training', () => {
  it('shows today, the logger and the empty state', async () => {
    const s = await stores()
    const { root } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    expect(q(root, 'oyl-day-nav')!.shadowRoot!.querySelector('h2')).toHaveTextContent(formatDayHeading(today()))
    expect(q(root, 'oyl-activity-form')).not.toBeNull()
    expect(q(root, '[data-role="empty"]')).toHaveTextContent(`No activities logged for ${formatDayHeading(today())}`)
    expect(q(root, '[data-role="summary"]')).toBeNull()
  })

  it('lists only the day\'s sessions, newest first, with a minutes summary', async () => {
    const t = today()
    const early = new ActivitySession({ occurredAt: at(t, 7), activity: run, quantities: [Quantity.of(30, 'minutes'), Quantity.of(5, 'km')] })
    const late = new ActivitySession({ occurredAt: at(t, 18), activity: { id: run.id, slug: 'run' }, quantities: [Quantity.of(15, 'minutes')] })
    const yesterday = new ActivitySession({ occurredAt: at(t.addDays(-1), 7), activity: run })
    const note = new Note({ occurredAt: at(t, 9), text: 'not a session' })
    const s = await stores([early, late, yesterday, note])
    const { root } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    const rows = qa(root, 'oyl-item-row') as any[]
    expect(rows.map((r) => [r.label, r.value])).toEqual([['Run', '15 min'], ['Run', '30 min · 5 km']])
    expect(q(root, '[data-role="summary"]')).toHaveTextContent('2 sessions · 45 min')
  })

  it('a confirmed delete removes the session through the store and announces', async () => {
    const t = today()
    const one = new ActivitySession({ occurredAt: at(t, 7), activity: run, quantities: [Quantity.of(20, 'minutes')] })
    const s = await stores([one])
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    q(root, 'oyl-item-row')!.dispatchEvent(new CustomEvent('remove', { detail: one.id, bubbles: true, composed: true }))
    await flush(); await waitForChanges()
    expect(s.journal.remove).toHaveBeenCalledWith(one.id)
    expect(qa(root, 'oyl-item-row')).toHaveLength(0)
    expect(q(root, 'oyl-day-nav')!.getAttribute('announcement') ?? (q(root, 'oyl-day-nav') as any).announcement).toBe('Session deleted')
  })

  it('lists the day\'s planned workouts with their exercises in the person\'s units', async () => {
    const w = new PlannedWorkout({ title: 'Push day', day: today(), exercises: routine.exercises })
    const s = await stores([], [run], [w])
    const { root } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" units="imperial" />)
    const row = q(root, '[data-role="workouts"] oyl-item-row') as any
    expect(row.label).toBe('Push day')
    expect(row.lines).toEqual(['Bench press: 3 × 8 reps @ 88.2 lb · rest 1 min'])
    expect(row.value).toBe('~4 min') // 3 × 24 s + 2 × 60 s rest
    expect(row.action).toEqual({ act: 'done', label: 'Mark done' })
  })

  it('Mark done logs a Workout session (creating the private activity) and completes the plan with it', async () => {
    const w = new PlannedWorkout({ title: 'Push day', day: today(), exercises: routine.exercises })
    const s = await stores([], [run], [w])
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    q(root, '[data-role="workouts"] oyl-item-row')!.dispatchEvent(new CustomEvent('act', { detail: { act: 'done', itemId: w.id }, bubbles: true, composed: true }))
    await flush(); await flush(); await waitForChanges()
    const created = s.activities.add.mock.calls[0][0] as any
    expect([created.slug, created.toJSON().visibility]).toEqual(['workout', 'private'])
    const session = s.journal.add.mock.calls[0][0] as any
    expect(session.kind).toBe('activity-session')
    expect(session.note).toBe('Push day')
    expect(s.planner.complete).toHaveBeenCalledWith(w.id, w.day, session.id)
    const row = q(root, '[data-role="workouts"] oyl-item-row') as any
    expect(row.value).toBe('Done')
    expect(row.action).toBeUndefined()
  })

  it('removing an open planned workout cancels it (so Repeat never brings it back); a done one is deleted', async () => {
    const w = new PlannedWorkout({ title: 'Push day', day: today(), exercises: routine.exercises })
    const done = new PlannedWorkout({ title: 'Easy run', day: today(), exercises: routine.exercises })
    done.complete(today())
    const s = await stores([], [run], [w, done])
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    const rowFor = (id: string) => (qa(root, '[data-role="workouts"] oyl-item-row') as any[]).find((r) => r.itemId === id)!
    rowFor(w.id).dispatchEvent(new CustomEvent('remove', { detail: w.id, bubbles: true, composed: true }))
    await flush(); await waitForChanges()
    expect(s.planner.cancel).toHaveBeenCalledWith(w.id)
    expect(s.planner.remove).not.toHaveBeenCalled()
    rowFor(done.id).dispatchEvent(new CustomEvent('remove', { detail: done.id, bubbles: true, composed: true }))
    await flush(); await waitForChanges()
    expect(s.planner.remove).toHaveBeenCalledWith(done.id)
    expect(q(root, '[data-role="workouts"]')).toBeNull()
  })

  it('orders the day\'s planned workouts by time of day and labels them with it', async () => {
    const t = today()
    const any = new PlannedWorkout({ title: 'Walk', day: t, exercises: routine.exercises })
    const mid = new PlannedWorkout({ title: 'Rows', day: t, slot: 'midday', exercises: routine.exercises })
    const morn = new PlannedWorkout({ title: 'Y-T-W raises', day: t, slot: 'morning', exercises: routine.exercises })
    const s = await stores([], [run], [any, mid, morn])
    const { root } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    expect((qa(root, '[data-role="workouts"] oyl-item-row') as any[]).map((r) => r.label)).toEqual(['Morning · Y-T-W raises', 'Midday · Rows', 'Walk'])
  })

  it('"Repeat" copies the shown Monday–Sunday week forward and a second click adds nothing', async () => {
    const mon = DayKey.of('2026-12-14')
    const wed = mon.addDays(2)
    const a = new PlannedWorkout({ title: 'Y-T-W raises', day: mon, slot: 'morning', exercises: routine.exercises })
    const b = new PlannedWorkout({ title: 'Rows', day: wed, slot: 'midday', exercises: routine.exercises })
    const s = await stores([], [run], [a, b])
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    q(root, 'oyl-day-nav')!.dispatchEvent(new CustomEvent('dayChange', { detail: wed, bubbles: true, composed: true }))
    await waitForChanges()
    const weeks = q(root, 'ui-select[name="repeatWeeks"]') as any
    expect(weeks.value).toBe('4')
    weeks.dispatchEvent(new CustomEvent('uiChange', { detail: { value: '2' }, bubbles: true, composed: true }))
    await waitForChanges()
    const button = q(root, 'ui-button[data-act="repeat-week"]')!
    ;(button.shadowRoot?.querySelector('button') ?? button).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await flush(); await flush(); await waitForChanges()
    const added = s.planner.add.mock.calls.map((c) => c[0] as any)
    expect(added.map((p) => `${p.due.value} ${p.slot} ${p.title}`)).toEqual([
      '2026-12-21 morning Y-T-W raises', '2026-12-28 morning Y-T-W raises', '2026-12-23 midday Rows', '2026-12-30 midday Rows',
    ])
    expect(q(root, '[data-role="repeat-status"]')).toHaveTextContent('Added 4 workouts over the next 2 weeks')
    ;(button.shadowRoot?.querySelector('button') ?? button).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await flush(); await flush(); await waitForChanges()
    expect(s.planner.add).toHaveBeenCalledTimes(4)
    expect(q(root, '[data-role="repeat-status"]')).toHaveTextContent('Already planned')
  })

  it('Repeat: shown on any day of a week with workouts, named by its week count, adds once on a double-click, never re-adds a canceled copy', async () => {
    const mon = DayKey.of('2026-12-14')
    const sun = mon.addDays(6)
    const a = new PlannedWorkout({ title: 'Rows', day: mon, slot: 'midday', exercises: routine.exercises })
    const b = new PlannedWorkout({ title: 'Dips', day: mon, slot: 'morning', exercises: routine.exercises })
    const canceled = new PlannedWorkout({ title: 'Dips', day: mon.addDays(7), slot: 'morning', exercises: routine.exercises })
    canceled.cancel()
    const s = await stores([], [run], [a, b, canceled])
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    q(root, 'oyl-day-nav')!.dispatchEvent(new CustomEvent('dayChange', { detail: sun, bubbles: true, composed: true }))
    await waitForChanges()
    expect(q(root, '[data-role="workouts"]')).toBeNull()
    const button = q(root, 'ui-button[data-act="repeat-week"]')!
    expect(button).toHaveTextContent('Repeat 4 weeks')
    const inner = () => button.shadowRoot?.querySelector('button') ?? button
    inner().dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    inner().dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await flush(); await flush(); await flush(); await waitForChanges()
    const added = s.planner.add.mock.calls.map((c) => c[0] as any)
    // Rows × 4 weeks, Dips × 3 (its week-1 copy was canceled)
    expect(added).toHaveLength(7)
    expect(added.filter((p) => p.title === 'Dips').map((p) => p.due.value)).toEqual(['2026-12-28', '2027-01-04', '2027-01-11'])
  })

  it('Repeat reports a failed save and how far it got', async () => {
    const mon = DayKey.of('2026-12-14')
    const a = new PlannedWorkout({ title: 'Rows', day: mon, exercises: routine.exercises })
    const s = await stores([], [run], [a])
    let n = 0
    s.planner.add.mockImplementation(async (p: any) => { if (++n === 2) throw new Error('storage full'); return p })
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    q(root, 'oyl-day-nav')!.dispatchEvent(new CustomEvent('dayChange', { detail: mon, bubbles: true, composed: true }))
    await waitForChanges()
    const button = q(root, 'ui-button[data-act="repeat-week"]')!
    ;(button.shadowRoot?.querySelector('button') ?? button).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await flush(); await flush(); await waitForChanges()
    expect(q(root, '[data-role="repeat-status"]')).toHaveTextContent('Added 1 of 4, then saving failed (storage full). Try again')
  })
})
