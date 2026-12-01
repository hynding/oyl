import { ActivitySession } from '../activity/activity-session.js'
import type { Id } from '../core/id.js'
import { Quantity } from '../core/quantity.js'
import { type Exercise, estimateMinutes } from './exercise.js'

/** The catalog activity planned workouts log against when marked done. */
export const WORKOUT_ACTIVITY = { name: 'Workout', slug: 'workout' } as const

/**
 * The session a done workout logs: estimated minutes, the total distance of its distance
 * exercises (km, when any), and the workout's title as the note.
 */
export function workoutSession(
  workout: { title: string; exercises: readonly Exercise[] },
  activity: { id: Id; slug: string },
  occurredAt: Date,
): ActivitySession {
  const km = workout.exercises
    .filter((e) => e.target.kind === 'distance')
    .reduce((sum, e) => sum + e.sets * e.target.amount, 0)
  return new ActivitySession({
    occurredAt,
    note: workout.title,
    activity,
    quantities: [Quantity.of(estimateMinutes(workout.exercises), 'minutes'), ...(km > 0 ? [Quantity.of(Math.round(km * 100) / 100, 'km')] : [])],
  })
}
