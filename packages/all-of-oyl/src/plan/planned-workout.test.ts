import { describe, expect, it } from 'vitest'
import { PlannedWorkout, compareWorkouts, type WorkoutSlot } from './planned-workout.js'
import { revivePlan } from '../index.js'
import { DayKey } from '../core/day-key.js'
import { Id } from '../core/id.js'
import { DomainError } from '../core/domain-error.js'

const routineId = Id.of('00000000-0000-4000-8000-000000000041')
const exercises = [
  { name: 'Squat', sets: 5, target: { kind: 'reps' as const, amount: 5 }, load: 60 },
  { name: 'Run', sets: 1, target: { kind: 'distance' as const, amount: 3 } },
]

describe('PlannedWorkout slot', () => {
  it('stores a time-of-day slot in details and revives it', () => {
    const w = new PlannedWorkout({ title: 'Y-T-W', day: DayKey.of('2026-12-14'), slot: 'morning', exercises })
    expect(w.slot).toBe('morning')
    const json = w.toJSON()
    expect((json.details as Record<string, unknown>).slot).toBe('morning')
    const back = PlannedWorkout.fromJSON(JSON.parse(JSON.stringify(json)))
    expect(back.slot).toBe('morning')
    expect(back.toJSON()).toEqual(json)
    expect('slot' in (new PlannedWorkout({ title: 'x', day: DayKey.of('2026-12-14'), exercises }).toJSON().details as object)).toBe(false)
  })

  it('reads an unknown slot (a newer build\'s) as any time instead of refusing the row', () => {
    const json = new PlannedWorkout({ title: 'x', day: DayKey.of('2026-12-14'), slot: 'midday', exercises }).toJSON()
    ;(json.details as Record<string, unknown>).slot = 'brunch'
    const back = PlannedWorkout.fromJSON(json)
    expect(back.slot).toBeUndefined()
    // ...and keeps it on the way back out, so this build's save never erases a newer build's slot
    expect((back.toJSON().details as Record<string, unknown>).slot).toBe('brunch')
  })

  it('keeps unknown details keys through a round-trip', () => {
    const json = new PlannedWorkout({ title: 'x', day: DayKey.of('2026-12-14'), exercises }).toJSON()
    ;(json.details as Record<string, unknown>).intensity = 'easy'
    expect((PlannedWorkout.fromJSON(json).toJSON().details as Record<string, unknown>).intensity).toBe('easy')
  })

  it('orders a day by slot: morning, midday, evening, then any time', () => {
    const day = DayKey.of('2026-12-14')
    const make = (title: string, slot?: WorkoutSlot) => new PlannedWorkout({ title, day, ...(slot ? { slot } : {}), exercises })
    const list = [make('any'), make('eve', 'evening'), make('mid', 'midday'), make('morn', 'morning')]
    expect([...list].sort(compareWorkouts).map((w) => w.title)).toEqual(['morn', 'mid', 'eve', 'any'])
  })
})

describe('PlannedWorkout', () => {
  it('is a plan due on its day carrying a snapshot of exercises', () => {
    const w = new PlannedWorkout({ title: '5×5', day: DayKey.of('2026-12-02'), routineId, exercises })
    expect(w.kind).toBe('planned-workout')
    expect(w.due?.value).toBe('2026-12-02')
    expect(w.routineId).toBe(routineId)
    expect(w.exercises).toHaveLength(2)
  })

  it('stores its payload in details and revives through revivePlan, status included', () => {
    const w = new PlannedWorkout({ title: '5×5', day: DayKey.of('2026-12-02'), routineId, exercises })
    w.complete(DayKey.of('2026-12-02'), Id.of('00000000-0000-4000-8000-000000000051'))
    const json = w.toJSON()
    expect(json.details).toEqual({ routineId, exercises })
    const back = revivePlan(JSON.parse(JSON.stringify(json)))
    expect(back.kind).toBe('planned-workout')
    expect(back.toJSON()).toEqual(json)
  })

  it('needs at least one exercise and a details payload', () => {
    let caught: unknown
    try { new PlannedWorkout({ title: 'x', day: DayKey.of('2026-12-02'), exercises: [] }) } catch (e) { caught = e }
    expect((caught as DomainError).code).toBe('INVALID_QUANTITY')
    const json = new PlannedWorkout({ title: 'x', day: DayKey.of('2026-12-02'), exercises }).toJSON()
    const { details: _d, ...noDetails } = json
    caught = undefined
    try { PlannedWorkout.fromJSON(noDetails) } catch (e) { caught = e }
    expect((caught as DomainError).code).toBe('MALFORMED_JSON')
  })
})
