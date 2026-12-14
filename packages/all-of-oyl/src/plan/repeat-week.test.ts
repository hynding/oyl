import { describe, expect, it } from 'vitest'
import { PlannedWorkout } from './planned-workout.js'
import { repeatWeek, weekOf } from './repeat-week.js'
import { DayKey } from '../core/day-key.js'
import { Id } from '../core/id.js'

const exercises = [{ name: 'Rows', sets: 2, target: { kind: 'reps' as const, amount: 10 } }]
const routineId = Id.of('5a17e000-0000-4000-8000-000000000014')
const mon = DayKey.of('2026-12-14')
const plan = (title: string, day: DayKey, slot?: 'morning' | 'midday') =>
  new PlannedWorkout({ title, day, routineId, ...(slot ? { slot } : {}), exercises })
const show = (cs: readonly PlannedWorkout[]) => cs.map((c) => `${c.day.value} ${c.slot ?? '-'} ${c.title}`)

describe('weekOf', () => {
  it('is the Monday–Sunday week holding the day', () => {
    const w = weekOf(DayKey.of('2026-12-17'))
    expect([w.start.value, w.end.value]).toEqual(['2026-12-14', '2026-12-20'])
    expect(weekOf(DayKey.of('2026-12-20')).start.value).toBe('2026-12-14')
    expect(weekOf(mon).start.value).toBe('2026-12-14')
  })
})

describe('repeatWeek', () => {
  it('copies the week into each following week as fresh open plans keeping title, slot, routine and exercises', () => {
    const src = [plan('Y-T-W', mon, 'morning'), plan('Rows', mon.addDays(1), 'midday')]
    src[0]!.complete(mon)
    const { copies, plannedWeeks, pastWeeks } = repeatWeek(src, src, 2)
    expect(show(copies)).toEqual([
      '2026-12-21 morning Y-T-W', '2026-12-22 midday Rows', '2026-12-28 morning Y-T-W', '2026-12-29 midday Rows',
    ])
    expect([plannedWeeks, pastWeeks]).toEqual([0, 0])
    for (const c of copies) {
      expect(c.status).toBe('open')
      expect(c.routineId).toBe(routineId)
      expect(c.exercises).toEqual(exercises)
      expect(src.some((s) => s.id === c.id)).toBe(false)
    }
  })

  it('leaves alone any week that already holds an open or done workout, so repeating twice adds nothing', () => {
    const src = [plan('Rows', mon, 'midday'), plan('Dips', mon.addDays(2))]
    const done = plan('Other', mon.addDays(14))
    done.complete(mon.addDays(14))
    const canceled = plan('Gone', mon.addDays(21))
    canceled.cancel() // hidden on screen, so its week counts as empty
    const first = repeatWeek(src, [plan('Something', mon.addDays(9)), done, canceled], 3)
    expect(show(first.copies)).toEqual(['2027-01-04 midday Rows', '2027-01-06 - Dips'])
    expect(first.plannedWeeks).toBe(2)
    expect(repeatWeek(src, [...first.copies, plan('Something', mon.addDays(9)), done], 3).copies).toEqual([])
  })

  it('does not copy canceled sources', () => {
    const dropped = plan('Dips', mon)
    dropped.cancel()
    expect(show(repeatWeek([plan('Rows', mon), dropped], [], 1).copies)).toEqual(['2026-12-21 - Rows'])
  })

  it('never plans a copy before the given first day, and counts weeks that are wholly past', () => {
    const src = [plan('Rows', mon), plan('Dips', mon.addDays(4))]
    // Today is Wednesday of the week after next: that week gets only Friday's copy.
    const r = repeatWeek(src, [], 3, mon.addDays(16))
    expect(show(r.copies)).toEqual(['2027-01-01 - Dips', '2027-01-04 - Rows', '2027-01-08 - Dips'])
    expect(r.pastWeeks).toBe(1)
    // A partly-past week where every copy's day has gone counts as past too.
    expect(repeatWeek([plan('Rows', mon)], [], 1, mon.addDays(10))).toMatchObject({ copies: [], pastWeeks: 1 })
  })

  it('keeps details a newer build stored (an unknown slot, extra keys) on the copies', () => {
    const json = plan('Rows', mon).toJSON()
    ;(json.details as Record<string, unknown>).slot = 'late-night'
    ;(json.details as Record<string, unknown>).intensity = 'easy'
    const src = PlannedWorkout.fromJSON(json)
    const [copy] = repeatWeek([src], [], 1).copies
    expect(copy!.toJSON().details).toMatchObject({ slot: 'late-night', intensity: 'easy' })
  })

  it('returns nothing for an empty week', () => {
    expect(repeatWeek([], [], 4)).toEqual({ copies: [], plannedWeeks: 0, pastWeeks: 0 })
  })
})
