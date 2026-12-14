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

describe('weekOf', () => {
  it('is the Monday–Sunday week holding the day', () => {
    const w = weekOf(DayKey.of('2026-12-17'))
    expect([w.start.value, w.end.value]).toEqual(['2026-12-14', '2026-12-20'])
    expect(weekOf(DayKey.of('2026-12-20')).start.value).toBe('2026-12-14')
    expect(weekOf(mon).start.value).toBe('2026-12-14')
  })
})

describe('repeatWeek', () => {
  it('copies each workout 7·k days later as fresh open plans keeping title, slot, routine and exercises', () => {
    const src = [plan('Y-T-W', mon, 'morning'), plan('Rows', mon.addDays(1), 'midday')]
    src[0]!.complete(mon)
    const copies = repeatWeek(src, src, 2)
    expect(copies.map((c) => `${c.day.value} ${c.slot} ${c.title}`)).toEqual([
      '2026-12-21 morning Y-T-W', '2026-12-28 morning Y-T-W', '2026-12-22 midday Rows', '2026-12-29 midday Rows',
    ])
    for (const c of copies) {
      expect(c.status).toBe('open')
      expect(c.routineId).toBe(routineId)
      expect(c.exercises).toEqual(exercises)
      expect(src.some((s) => s.id === c.id)).toBe(false)
    }
  })

  it('skips canceled sources and copies that already exist, so repeating twice adds nothing', () => {
    const keep = plan('Rows', mon, 'midday')
    const dropped = plan('Dips', mon, 'morning')
    dropped.cancel()
    const already = plan('Rows', mon.addDays(7), 'midday')
    const first = repeatWeek([keep, dropped], [keep, dropped, already], 2)
    expect(first.map((c) => c.day.value)).toEqual(['2026-12-28'])
    expect(repeatWeek([keep], [keep, already, ...first], 2)).toEqual([])
  })

  it('never brings back a copy the person canceled', () => {
    const src = plan('Rows', mon, 'midday')
    const canceled = plan('Rows', mon.addDays(7), 'midday')
    canceled.cancel()
    expect(repeatWeek([src], [src, canceled], 2).map((c) => c.day.value)).toEqual(['2026-12-28'])
  })

  it('repeats a snack planned twice in the same slot twice', () => {
    const a = plan('Dead bugs', mon)
    const b = plan('Dead bugs', mon)
    expect(repeatWeek([a, b], [a, b], 1)).toHaveLength(2)
    const once = repeatWeek([a, b], [a, b, plan('Dead bugs', mon.addDays(7))], 1)
    expect(once).toHaveLength(1)
  })

  it('treats a different slot as a different snack', () => {
    const src = plan('Rows', mon, 'morning')
    expect(repeatWeek([src], [src, plan('Rows', mon.addDays(7), 'midday')], 1)).toHaveLength(1)
  })

  it('never plans a copy before the given first day', () => {
    const src = plan('Rows', mon)
    expect(repeatWeek([src], [src], 3, mon.addDays(8)).map((c) => c.day.value)).toEqual(['2026-12-28', '2027-01-04'])
  })
})
