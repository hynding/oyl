import type { DayKey } from '../core/day-key.js'
import { DayRange } from '../core/day-range.js'
import { PlannedWorkout } from './planned-workout.js'

/** The Monday–Sunday week holding `day`. */
export function weekOf(day: DayKey): DayRange {
  const start = day.addDays(1 - day.weekday())
  return DayRange.of(start, start.addDays(6))
}

const key = (w: PlannedWorkout, day: DayKey) => `${day.value}|${w.slot ?? ''}|${w.title}`

/**
 * Repeat a week of planned workouts: each non-canceled source is copied 7·k days later
 * (k = 1…weeks) as a fresh open plan with the same title, slot, routine and exercises. A copy
 * is skipped when `existing` already holds a non-canceled planned workout with the same day,
 * slot and title, so repeating the same week twice adds nothing. Returned in source order,
 * then by week.
 */
export function repeatWeek(source: readonly PlannedWorkout[], existing: readonly PlannedWorkout[], weeks: number): PlannedWorkout[] {
  const taken = new Set(existing.filter((w) => w.status !== 'canceled').map((w) => key(w, w.day)))
  const copies: PlannedWorkout[] = []
  for (const w of source) {
    if (w.status === 'canceled') continue
    for (let k = 1; k <= weeks; k++) {
      const day = w.day.addDays(7 * k)
      if (taken.has(key(w, day))) continue
      taken.add(key(w, day))
      copies.push(new PlannedWorkout({
        title: w.title, day, exercises: w.exercises,
        ...(w.routineId !== undefined ? { routineId: w.routineId } : {}),
        ...(w.slot !== undefined ? { slot: w.slot } : {}),
      }))
    }
  }
  return copies
}
