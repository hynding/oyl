import { render, h, describe, it, expect, vi } from '@stencil/vitest'
import { DayKey } from '@oyl/all-of-oyl'

const q = (root: HTMLElement, sel: string) => root.shadowRoot!.querySelector(sel)
const qa = (root: HTMLElement, sel: string) => [...root.shadowRoot!.querySelectorAll(sel)]
const field = (root: HTMLElement, name: string) => q(root, `ui-field[name="${name}"]`) as HTMLElement & { value: string }
const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
const submit = (root: HTMLElement) => { const f = q(root, 'form')!; const ev = f.ownerDocument.createEvent('Event'); ev.initEvent('submit', true, true); f.dispatchEvent(ev) }
const flush = () => new Promise((r) => setTimeout(r, 0))
const day = DayKey.of('2026-12-01')
const store = () => ({ add: vi.fn(async (e: unknown) => e) })

describe('oyl-water-log', () => {
  it('metric presets log 250/500 ml as a "Water" consumption on the shown day', async () => {
    const s = store()
    const { root, waitForChanges } = await render(<oyl-water-log store={s} day={day} />)
    expect(qa(root, 'button.preset').map((b) => b.textContent)).toEqual(['+250 ml', '+500 ml'])
    const logged = vi.fn()
    root.addEventListener('logged', logged)
    click(qa(root, 'button.preset')[1]!)
    await flush(); await waitForChanges()
    const c = s.add.mock.calls[0]![0] as any
    expect(c.kind).toBe('consumption')
    expect(c.note).toBe('Water')
    expect(c.nutrients).toEqual({ waterMl: 500 })
    expect(c.occurredAt.toISOString().slice(0, 10) <= '2026-12-02').toBe(true)
    expect(logged).toHaveBeenCalledTimes(1)
  })

  it('imperial presets and the custom amount are fl oz, stored as ml', async () => {
    const s = store()
    const { root, waitForChanges } = await render(<oyl-water-log store={s} day={day} units="imperial" />)
    expect(qa(root, 'button.preset').map((b) => b.textContent)).toEqual(['+8 fl oz', '+16 fl oz'])
    field(root, 'water').value = '12'
    submit(root)
    await flush(); await waitForChanges()
    expect((s.add.mock.calls[0]![0] as any).nutrients.waterMl).toBeCloseTo(354.88, 2)
    expect(field(root, 'water').value).toBe('')
  })

  it('rejects a blank or non-positive custom amount', async () => {
    const s = store()
    const { root, waitForChanges } = await render(<oyl-water-log store={s} day={day} />)
    field(root, 'water').value = '0'
    submit(root)
    await flush(); await waitForChanges()
    expect(s.add).not.toHaveBeenCalled()
    expect(q(root, '[data-role="error"]')!.textContent).toBe('Enter a positive amount')
  })
})
