import { render, h, describe, it, expect, vi } from '@stencil/vitest'
import { Activity, DayKey } from '@oyl/all-of-oyl'
import { core } from '../../../vitest-setup.js'

const q = (root: HTMLElement, sel: string) => root.shadowRoot!.querySelector(sel)
const field = (root: HTMLElement, name: string) => q(root, `ui-field[name="${name}"]`) as HTMLElement & { value: string }
const select = (root: HTMLElement, name: string) => q(root, `ui-select[name="${name}"]`) as HTMLElement & { value: string; options: { value: string; label: string }[] }
const submit = (root: HTMLElement) => { const f = q(root, 'form')!; const ev = f.ownerDocument.createEvent('Event'); ev.initEvent('submit', true, true); f.dispatchEvent(ev) }
const flush = () => new Promise((r) => setTimeout(r, 0))
const pick = (root: HTMLElement, name: string, value: string) => select(root, name).dispatchEvent(new CustomEvent('uiChange', { detail: { value }, bubbles: true, composed: true }))
const day = DayKey.of('2026-12-01')

const run = new Activity({ name: 'Run', slug: 'run' })
const yoga = new Activity({ name: 'Yoga', slug: 'yoga' })

async function stores(activities: Activity[] = [run, yoga]) {
  const { signal } = await core()
  const rev = signal(0)
  const list = [...activities]
  return {
    journal: { add: vi.fn(async (e: unknown) => e) },
    activities: {
      all: () => { rev.get(); return [...list] },
      add: vi.fn(async (a: Activity) => { list.push(a); rev.set(rev.get() + 1); return a }),
    },
  }
}

describe('oyl-activity-form', () => {
  it('offers the catalog plus "New activity…", defaulting to the first activity and the shown day', async () => {
    const s = await stores()
    const { root } = await render(<oyl-activity-form store={s.journal} activities={s.activities} day={day} />)
    expect(select(root, 'activity').options.map((o) => o.label)).toEqual(['Run', 'Yoga', 'New activity…'])
    expect(select(root, 'activity').value).toBe(run.id)
    expect(field(root, 'newActivity')).toBeNull()
    expect(field(root, 'when').value).toMatch(/^2026-12-01T\d{2}:\d{2}$/)
  })

  it('logs a session with minutes and km quantities, emits logged and resets', async () => {
    const s = await stores()
    const { root, waitForChanges } = await render(<oyl-activity-form store={s.journal} activities={s.activities} day={day} />)
    const logged = vi.fn()
    root.addEventListener('logged', logged)
    pick(root, 'activity', yoga.id)
    await waitForChanges()
    field(root, 'minutes').value = '40'
    field(root, 'distance').value = ''
    field(root, 'note').value = 'vinyasa'
    submit(root)
    await flush(); await waitForChanges()
    expect(s.journal.add).toHaveBeenCalledTimes(1)
    const session = s.journal.add.mock.calls[0]![0] as any
    expect(session.kind).toBe('activity-session')
    expect(session.activityId).toBe(yoga.id)
    expect(session.slug).toBe('yoga')
    expect(session.note).toBe('vinyasa')
    expect(session.quantities.map((x: any) => [x.amount, x.unit])).toEqual([[40, 'minutes']])
    expect(logged).toHaveBeenCalledTimes(1)
    expect(field(root, 'minutes').value).toBe('')
    expect(select(root, 'activity').value).toBe(yoga.id)
  })

  it('"New activity…" creates the catalog entry, then logs against it', async () => {
    const s = await stores([])
    const { root, waitForChanges } = await render(<oyl-activity-form store={s.journal} activities={s.activities} day={day} />)
    expect(select(root, 'activity').value).toBe('__new')
    field(root, 'newActivity').value = 'Push-ups'
    field(root, 'minutes').value = '10'
    submit(root)
    await flush(); await waitForChanges()
    expect(s.activities.add).toHaveBeenCalledTimes(1)
    const created = s.activities.add.mock.calls[0]![0] as Activity
    expect([created.name, created.slug]).toEqual(['Push-ups', 'push_ups'])
    expect(created.toJSON().visibility).toBe('private')
    expect((s.journal.add.mock.calls[0]![0] as any).activityId).toBe(created.id)
  })

  it('reuses an existing activity with the same name instead of duplicating it', async () => {
    const s = await stores()
    const { root, waitForChanges } = await render(<oyl-activity-form store={s.journal} activities={s.activities} day={day} />)
    pick(root, 'activity', '__new')
    await waitForChanges()
    field(root, 'newActivity').value = 'run'
    field(root, 'minutes').value = '20'
    submit(root)
    await flush(); await waitForChanges()
    expect(s.activities.add).not.toHaveBeenCalled()
    expect((s.journal.add.mock.calls[0]![0] as any).activityId).toBe(run.id)
  })

  it('imperial: distance is typed in miles and stored in km', async () => {
    const s = await stores()
    const { root, waitForChanges } = await render(<oyl-activity-form store={s.journal} activities={s.activities} day={day} units="imperial" />)
    expect((field(root, 'distance') as any).label).toBe('Distance (mi, optional)')
    field(root, 'minutes').value = '30'
    field(root, 'distance').value = '3.1'
    submit(root)
    await flush(); await waitForChanges()
    const km = (s.journal.add.mock.calls[0]![0] as any).quantities.find((x: any) => x.unit === 'km')
    expect(km.amount).toBeCloseTo(4.989, 3)
  })

  it('an empty "when" errors before a new activity is created', async () => {
    const s = await stores([])
    const { root, waitForChanges } = await render(<oyl-activity-form store={s.journal} activities={s.activities} day={day} />)
    field(root, 'newActivity').value = 'Swim'
    field(root, 'when').value = ''
    submit(root)
    await flush(); await waitForChanges()
    expect(s.activities.add).not.toHaveBeenCalled()
    expect(s.journal.add).not.toHaveBeenCalled()
    expect(q(root, '[data-role="error"]')!.textContent).toBe('Pick when it happened')
  })

  it('rejects a non-positive amount inline without logging', async () => {
    const s = await stores()
    const { root, waitForChanges } = await render(<oyl-activity-form store={s.journal} activities={s.activities} day={day} />)
    field(root, 'minutes').value = '-5'
    submit(root)
    await flush(); await waitForChanges()
    expect(s.journal.add).not.toHaveBeenCalled()
    expect(q(root, '[data-role="error"]')!.textContent).toBe('Minutes must be a positive number')
  })

  it('an empty form logs nothing: a session needs minutes or a distance', async () => {
    const s = await stores()
    const { root, waitForChanges } = await render(<oyl-activity-form store={s.journal} activities={s.activities} day={day} />)
    submit(root)
    await flush(); await waitForChanges()
    expect(s.journal.add).not.toHaveBeenCalled()
    expect(q(root, '[data-role="error"]')!.textContent).toBe('Enter minutes or a distance')
  })
})
