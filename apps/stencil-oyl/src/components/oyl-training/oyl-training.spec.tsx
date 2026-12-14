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
      add: vi.fn(async (p: Plan) => { planned.push(p); pRev.set(pRev.get() + 1); return p }),
      complete: vi.fn(async (id: string, on: DayKey, entryId?: string) => { planned.find((p) => p.id === id)!.complete(on, entryId as any); pRev.set(pRev.get() + 1) }),
      remove: vi.fn(async (id: string) => { const i = planned.findIndex((p) => p.id === id); if (i >= 0) planned.splice(i, 1); pRev.set(pRev.get() + 1) }),
      repeatWorkoutsWeek: vi.fn(async (_day: DayKey, _weeks: number, _today: DayKey): Promise<{ added: number; total: number; plannedWeeks: number; pastWeeks: number; error?: string }> => ({ added: 4, total: 4, plannedWeeks: 0, pastWeeks: 0 })),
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

  it('removing a planned workout goes through the planner', async () => {
    const w = new PlannedWorkout({ title: 'Push day', day: today(), slot: 'morning', exercises: routine.exercises })
    const s = await stores([], [run], [w])
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    const row = q(root, '[data-role="workouts"] oyl-item-row') as any
    expect(row.removeLabel).toBe('Remove planned workout Morning · Push day')
    row.dispatchEvent(new CustomEvent('remove', { detail: w.id, bubbles: true, composed: true }))
    await flush(); await waitForChanges()
    expect(s.planner.remove).toHaveBeenCalledWith(w.id)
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

  const clickRepeat = (root: HTMLElement) => {
    const button = q(root, 'ui-button[data-act="repeat-week"]')!
    ;(button.shadowRoot?.querySelector('button') ?? button).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
  }
  const showDay = async (root: HTMLElement, waitForChanges: () => Promise<void>, d: DayKey) => {
    q(root, 'oyl-day-nav')!.dispatchEvent(new CustomEvent('dayChange', { detail: d, bubbles: true, composed: true }))
    await waitForChanges()
  }

  it('Repeat shows on any day of a week with workouts, reads "Repeat N weeks", and repeats that week from today', async () => {
    const mon = DayKey.of('2026-12-14')
    const s = await stores([], [run], [new PlannedWorkout({ title: 'Rows', day: mon, slot: 'midday', exercises: routine.exercises })])
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    await showDay(root, waitForChanges, mon.addDays(6))
    expect(q(root, '[data-role="workouts"]')).toBeNull()
    expect(q(root, 'ui-button[data-act="repeat-week"]')).toHaveTextContent('Repeat 4 weeks')
    ;(q(root, 'ui-select[name="repeatWeeks"]') as any).dispatchEvent(new CustomEvent('uiChange', { detail: { value: '2' }, bubbles: true, composed: true }))
    await waitForChanges()
    expect(q(root, 'ui-button[data-act="repeat-week"]')).toHaveTextContent('Repeat 2 weeks')
    clickRepeat(root)
    await flush(); await flush(); await waitForChanges()
    const [day, weeks, t] = s.planner.repeatWorkoutsWeek.mock.calls[0]!
    expect([day.value, weeks, t.value]).toEqual(['2026-12-14', 2, today().value])
    expect(q(root, '[data-role="repeat-status"]')).toHaveTextContent('Added 4 workouts')
    await showDay(root, waitForChanges, mon.addDays(14))
    expect(q(root, 'ui-button[data-act="repeat-week"]')).toBeNull() // that week has nothing to copy
  })

  it('Repeat runs once at a time and reports already-planned weeks, or a failure', async () => {
    const mon = DayKey.of('2026-12-14')
    const s = await stores([], [run], [new PlannedWorkout({ title: 'Rows', day: mon, exercises: routine.exercises })])
    let release!: () => void
    s.planner.repeatWorkoutsWeek.mockImplementationOnce(() => new Promise((r) => { release = () => r({ added: 0, total: 0, plannedWeeks: 4, pastWeeks: 0 }) }))
    s.planner.repeatWorkoutsWeek.mockResolvedValueOnce({ added: 0, total: 4, plannedWeeks: 0, pastWeeks: 0, error: 'storage full' })
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    await showDay(root, waitForChanges, mon)
    clickRepeat(root)
    clickRepeat(root)
    await flush(); await waitForChanges()
    expect(s.planner.repeatWorkoutsWeek).toHaveBeenCalledTimes(1)
    release()
    await flush(); await flush(); await waitForChanges()
    expect(q(root, '[data-role="repeat-status"]')).toHaveTextContent('Nothing to add: 4 weeks already planned, left as is')
    clickRepeat(root)
    await flush(); await flush(); await waitForChanges()
    expect(q(root, '[data-role="repeat-status"]')).toHaveTextContent('Saving failed (storage full). Nothing was added; try again.')
  })

  it('a Repeat result never shows under another week', async () => {
    const mon = DayKey.of('2026-12-14')
    const s = await stores([], [run], [
      new PlannedWorkout({ title: 'Rows', day: mon, exercises: routine.exercises }),
      new PlannedWorkout({ title: 'Rows', day: mon.addDays(7), exercises: routine.exercises }),
    ])
    let release!: () => void
    s.planner.repeatWorkoutsWeek.mockImplementationOnce(() => new Promise((r) => { release = () => r({ added: 3, total: 3, plannedWeeks: 0, pastWeeks: 0 }) }))
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    await showDay(root, waitForChanges, mon)
    clickRepeat(root)
    await flush()
    await showDay(root, waitForChanges, mon.addDays(7))
    release()
    await flush(); await flush(); await waitForChanges()
    expect(q(root, '[data-role="repeat-status"]')!.textContent).toBe('')
  })

  it('a Repeat result survives unrelated changes (logging an activity) but not a change to the week\'s plans', async () => {
    const mon = DayKey.of('2026-12-14')
    const w = new PlannedWorkout({ title: 'Rows', day: mon, exercises: routine.exercises })
    const s = await stores([], [run], [w])
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} planner={s.planner} routines={s.routines} tz="UTC" />)
    await showDay(root, waitForChanges, mon)
    clickRepeat(root)
    await flush(); await flush(); await waitForChanges()
    expect(q(root, '[data-role="repeat-status"]')).toHaveTextContent('Added 4 workouts')
    await s.journal.add(new ActivitySession({ occurredAt: at(mon, 9), activity: run, quantities: [Quantity.of(20, 'minutes')] }))
    await flush(); await waitForChanges()
    expect(q(root, '[data-role="repeat-status"]')).toHaveTextContent('Added 4 workouts')
    expect((q(root, 'ui-select[name="repeatWeeks"]') as any).options).toHaveLength(12)
    await s.planner.add(new PlannedWorkout({ title: 'Dips', day: mon.addDays(1), exercises: routine.exercises }))
    await flush(); await waitForChanges()
    expect(q(root, '[data-role="repeat-status"]')!.textContent).toBe('')
  })
})
