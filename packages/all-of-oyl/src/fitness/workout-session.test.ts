import { describe, expect, it } from 'vitest'
import { workoutSession } from './workout-session.js'
import { Id } from '../core/id.js'

const activity = { id: Id.of('00000000-0000-4000-8000-0000000000a1'), slug: 'workout' }
const at = new Date('2026-12-02T17:00:00Z')

describe('workoutSession', () => {
  it('logs estimated minutes and the workout title', () => {
    const s = workoutSession({ title: 'Push day', exercises: [{ name: 'Push-ups', sets: 3, target: { kind: 'reps', amount: 10 }, restSeconds: 60 }] }, activity, at)
    expect(s.kind).toBe('activity-session')
    expect(s.note).toBe('Push day')
    expect(s.activityId).toBe(activity.id)
    expect(s.quantities.map((q) => [q.unit, q.amount])).toEqual([['minutes', 4]])
  })

  it('adds the total distance (sets × km) when the workout has distance exercises', () => {
    const s = workoutSession({ title: 'Intervals', exercises: [{ name: 'Run', sets: 4, target: { kind: 'distance', amount: 0.4 } }, { name: 'Run', sets: 1, target: { kind: 'distance', amount: 1 } }] }, activity, at)
    expect(s.quantities.find((q) => q.unit === 'km')?.amount).toBe(2.6)
  })
})
