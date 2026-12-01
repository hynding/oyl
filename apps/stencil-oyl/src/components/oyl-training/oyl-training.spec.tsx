import { render, h, describe, it, expect, vi } from '@stencil/vitest'
import { Activity, ActivitySession, DayKey, Note, Quantity, type Entry } from '@oyl/all-of-oyl'
import { formatDayHeading } from '@oyl/all-of-oyl/format'
import { core } from '../../../vitest-setup.js'

const q = (root: HTMLElement, sel: string) => root.shadowRoot!.querySelector(sel)
const qa = (root: HTMLElement, sel: string) => [...root.shadowRoot!.querySelectorAll(sel)]
const flush = () => new Promise((r) => setTimeout(r, 0))
const today = () => DayKey.from(new Date(), 'UTC')
const at = (t: DayKey, h: number) => new Date(`${t.value}T${String(h).padStart(2, '0')}:00:00Z`)

const run = new Activity({ name: 'Run', slug: 'run' })

async function stores(entries: Entry[] = [], activities: Activity[] = [run]) {
  const { signal } = await core()
  const jRev = signal(0)
  const all = [...entries]
  return {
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
    const { root } = await render(<oyl-training store={s.journal} activities={s.activities} tz="UTC" />)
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
    const { root } = await render(<oyl-training store={s.journal} activities={s.activities} tz="UTC" />)
    const rows = qa(root, 'oyl-item-row') as any[]
    expect(rows.map((r) => [r.label, r.value])).toEqual([['Run', '15 min'], ['Run', '30 min · 5 km']])
    expect(q(root, '[data-role="summary"]')).toHaveTextContent('2 sessions · 45 min')
  })

  it('a confirmed delete removes the session through the store and announces', async () => {
    const t = today()
    const one = new ActivitySession({ occurredAt: at(t, 7), activity: run, quantities: [Quantity.of(20, 'minutes')] })
    const s = await stores([one])
    const { root, waitForChanges } = await render(<oyl-training store={s.journal} activities={s.activities} tz="UTC" />)
    q(root, 'oyl-item-row')!.dispatchEvent(new CustomEvent('remove', { detail: one.id, bubbles: true, composed: true }))
    await flush(); await waitForChanges()
    expect(s.journal.remove).toHaveBeenCalledWith(one.id)
    expect(qa(root, 'oyl-item-row')).toHaveLength(0)
    expect(q(root, 'oyl-day-nav')!.getAttribute('announcement') ?? (q(root, 'oyl-day-nav') as any).announcement).toBe('Session deleted')
  })
})
