import { render, h, describe, it, expect, vi } from '@stencil/vitest'
import type { Exercise } from '@oyl/all-of-oyl'

const qa = (root: HTMLElement, sel: string) => [...root.shadowRoot!.querySelectorAll(sel)]
const btn = (root: HTMLElement, i: number, field: string, dir: 1 | -1) =>
  root.shadowRoot!.querySelector(`button[data-index="${i}"][data-field="${field}"][data-dir="${dir}"]`) as HTMLButtonElement
const tap = (b: HTMLButtonElement) => b.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))

const squat: Exercise = { name: 'Back squat', sets: 3, target: { kind: 'reps', amount: 8 }, load: 40, restSeconds: 90 }
const plank: Exercise = { name: 'Plank', sets: 1, target: { kind: 'seconds', amount: 30 } }

describe('oyl-workout-editor', () => {
  it('shows each exercise with sets, target, load and rest in the person’s units', async () => {
    const { root } = await render(<oyl-workout-editor exercises={[squat, plank]} units="imperial" />)
    const rows = qa(root, '[data-role="exercise"]')
    expect(rows).toHaveLength(2)
    const values = (i: number) => [...rows[i]!.querySelectorAll('output')].map((o) => o.textContent)
    expect(values(0)).toEqual(['3', '8 reps', '88.2 lb', '1 min 30 s'])
    expect(values(1)).toEqual(['1', '30 s', 'none', '–'])
    expect(btn(root, 0, 'load', 1).getAttribute('aria-label')).toBe('More load (lb) for Back squat')
  })

  it('a stepper tap emits the adjusted list (SI), leaving the other exercises alone', async () => {
    const { root } = await render(<oyl-workout-editor exercises={[squat, plank]} />)
    const changed = vi.fn()
    root.addEventListener('exercisesChange', (e) => changed((e as CustomEvent).detail))
    tap(btn(root, 0, 'load', 1))
    expect(changed.mock.calls[0][0][0].load).toBe(42.5)
    expect(changed.mock.calls[0][0][1]).toBe(plank)
    tap(btn(root, 0, 'amount', -1))
    expect(changed.mock.calls[1][0][0].target.amount).toBe(7)
    tap(btn(root, 1, 'amount', 1))
    expect(changed.mock.calls[2][0][1].target.amount).toBe(35)
  })

  it('disables the minus at a floor (one set, no load, no rest)', async () => {
    const { root } = await render(<oyl-workout-editor exercises={[plank]} />)
    expect(btn(root, 0, 'sets', -1).disabled).toBe(true)
    expect(btn(root, 0, 'load', -1).disabled).toBe(true)
    expect(btn(root, 0, 'restSeconds', -1).disabled).toBe(true)
    expect(btn(root, 0, 'amount', -1).disabled).toBe(false)
  })

  it('shows an exercise\'s cue under its name, and "per side" on its target', async () => {
    const deadBugs: Exercise = { name: 'Dead bugs', sets: 2, target: { kind: 'reps', amount: 8 }, perSide: true, cue: 'Keep the low back down.' }
    const { root } = await render(<oyl-workout-editor exercises={[deadBugs, plank]} />)
    const rows = qa(root, '[data-role="exercise"]')
    expect(rows[0]!.querySelector('[data-role="cue"]')).toHaveTextContent('Keep the low back down.')
    expect(rows[0]!.querySelectorAll('output')[1]!.textContent).toBe('8 reps per side')
    expect(rows[1]!.querySelector('[data-role="cue"]')).toBeNull()
  })
})
