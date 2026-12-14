import { render, h, describe, it, expect, vi } from '@stencil/vitest'
import { DayKey, WorkoutRoutine, type Plan } from '@oyl/all-of-oyl'
import { core } from '../../../vitest-setup.js'

const q = (root: HTMLElement, sel: string) => root.shadowRoot!.querySelector(sel)
const field = (root: HTMLElement, name: string) => q(root, `ui-field[name="${name}"]`) as (HTMLElement & { value: string }) | null
const select = (root: HTMLElement, name: string) => q(root, `ui-select[name="${name}"]`) as (HTMLElement & { value: string; options: { value: string; label: string }[] }) | null
const pick = (root: HTMLElement, name: string, value: string) => select(root, name)!.dispatchEvent(new CustomEvent('uiChange', { detail: { value }, bubbles: true, composed: true }))
const click = (el: Element) => (el.shadowRoot?.querySelector('button, a') ?? el).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
const act = (root: HTMLElement, name: string) => q(root, `ui-button[data-act="${name}"]`)!
const flush = () => new Promise((r) => setTimeout(r, 0))
const day = DayKey.of('2026-12-02')

const library = new WorkoutRoutine({ name: 'Push day', slug: 'push_day', category: 'strength', description: 'Chest and shoulders.', exercises: [
  { name: 'Bench press', sets: 3, target: { kind: 'reps', amount: 8 }, load: 40, progression: { field: 'load', step: 2.5 } },
  { name: 'Push-ups', sets: 3, target: { kind: 'reps', amount: 10 }, progression: { field: 'amount', step: 1 } },
] }, { visibility: 'public' })
const mine = new WorkoutRoutine({ name: 'My push', slug: 'my_push', exercises: [{ name: 'Dips', sets: 2, target: { kind: 'reps', amount: 6 } }] }, { visibility: 'private' })

async function stores(routines: WorkoutRoutine[] = [mine, library]) {
  const { signal } = await core()
  const rev = signal(0)
  const all = [...routines]
  return {
    routines: {
      all: () => { rev.get(); return [...all] },
      save: vi.fn(async (r: WorkoutRoutine) => { all.push(r); rev.set(rev.get() + 1); return r }),
      remove: vi.fn(async (id: string) => { const i = all.findIndex((r) => r.id === id); if (i >= 0) all.splice(i, 1); rev.set(rev.get() + 1) }),
    },
    planner: { add: vi.fn(async (p: Plan) => p) },
  }
}

describe('oyl-workout-planner', () => {
  it('offers the library first, then my routines, and loads the first into the editor', async () => {
    const s = await stores()
    const { root } = await render(<oyl-workout-planner routines={s.routines} planner={s.planner} day={day} />)
    expect(select(root, 'routine')!.options.map((o) => o.label)).toEqual(['Push day', 'My push (mine)'])
    expect(select(root, 'routine')!.value).toBe(library.id)
    expect(q(root, '[data-role="description"]')).toHaveTextContent('Chest and shoulders.')
    expect(field(root, 'title')!.value).toBe('Push day')
    expect((q(root, 'oyl-workout-editor') as any).exercises).toHaveLength(2)
    expect(q(root, 'ui-button[data-act="delete-mine"]')).toBeNull()
  })

  it('adjust, apply progression, then add to the day: plans a snapshot and leaves the library untouched', async () => {
    const s = await stores()
    const { root, waitForChanges } = await render(<oyl-workout-planner routines={s.routines} planner={s.planner} day={day} />)
    const editor = q(root, 'oyl-workout-editor')!
    const tweaked = [{ ...library.exercises[0]!, sets: 4 }, library.exercises[1]!]
    editor.dispatchEvent(new CustomEvent('exercisesChange', { detail: tweaked, bubbles: true, composed: true }))
    await waitForChanges()
    click(act(root, 'progress'))
    await waitForChanges()
    field(root, 'title')!.value = 'Push (heavy)'
    click(act(root, 'plan'))
    await flush(); await waitForChanges()
    const plan = s.planner.add.mock.calls[0][0] as any
    expect(plan.kind).toBe('planned-workout')
    expect(plan.title).toBe('Push (heavy)')
    expect(plan.day.value).toBe('2026-12-02')
    expect(plan.routineId).toBe(library.id)
    expect(plan.exercises.map((e: any) => [e.sets, e.target.amount, e.load])).toEqual([[4, 8, 42.5], [3, 11, undefined]])
    expect(library.exercises[0]!.load).toBe(40)
    expect(q(root, '[data-role="status"]')).toHaveTextContent('Planned for')
  })

  it('Save as my routine keeps the adjusted numbers as a private copy and selects it; my routine can be deleted', async () => {
    const s = await stores()
    const { root, waitForChanges } = await render(<oyl-workout-planner routines={s.routines} planner={s.planner} day={day} />)
    click(act(root, 'progress'))
    await waitForChanges()
    field(root, 'myName')!.value = 'Push v2'
    click(act(root, 'save-mine'))
    await flush(); await waitForChanges()
    const saved = s.routines.save.mock.calls[0][0] as WorkoutRoutine
    expect([saved.name, saved.slug, saved.toJSON()['visibility']]).toEqual(['Push v2', 'push_v2', 'private'])
    expect(saved.exercises[0]!.load).toBe(42.5)
    expect(select(root, 'routine')!.value).toBe(saved.id)
    click(act(root, 'delete-mine'))
    await flush(); await waitForChanges()
    expect(s.routines.remove).toHaveBeenCalledWith(saved.id)
  })

  it('save as mine needs a name; with no routines it explains where the library comes from', async () => {
    const s = await stores()
    const { root, waitForChanges } = await render(<oyl-workout-planner routines={s.routines} planner={s.planner} day={day} />)
    click(act(root, 'save-mine'))
    await flush(); await waitForChanges()
    expect(q(root, '[data-role="error"]')).toHaveTextContent('Name your routine')
    expect(s.routines.save).not.toHaveBeenCalled()
    pick(root, 'routine', mine.id)
    await waitForChanges()
    expect(q(root, 'ui-button[data-act="delete-mine"]')).not.toBeNull()

    const empty = await stores([])
    const r2 = await render(<oyl-workout-planner routines={empty.routines} planner={empty.planner} day={day} />)
    expect(q(r2.root, '[data-role="no-routines"]')).toHaveTextContent('publish the starter library')
    expect(q(r2.root, 'ui-button[data-act="plan"]')).toBeNull()
  })

  it('plans the workout in the chosen time of day', async () => {
    const s = await stores()
    const { root, waitForChanges } = await render(<oyl-workout-planner routines={s.routines} planner={s.planner} day={day} />)
    expect(select(root, 'slot')!.options.map((o) => o.label)).toEqual(['Any time', 'Morning', 'Midday', 'Evening'])
    pick(root, 'slot', 'midday')
    await waitForChanges()
    click(act(root, 'plan'))
    await flush(); await waitForChanges()
    expect((s.planner.add.mock.calls[0][0] as any).slot).toBe('midday')
    pick(root, 'slot', '')
    await waitForChanges()
    click(act(root, 'plan'))
    await flush(); await waitForChanges()
    expect((s.planner.add.mock.calls[1][0] as any).slot).toBeUndefined()
  })
})
