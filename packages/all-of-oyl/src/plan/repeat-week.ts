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
 * is skipped when `existing` already holds a matching planned workout (same day, slot and
 * title) — canceled ones included, so a copy the person canceled never comes back, and
 * repeating the same week twice adds nothing. Matches are counted, so a snack planned twice
 * in one slot is repeated twice. With `notBefore` (today), no copy lands in the past — it
 * would only show up as overdue. Returned in source order, then by week.
 */
export function repeatWeek(source: readonly PlannedWorkout[], existing: readonly PlannedWorkout[], weeks: number, notBefore?: DayKey): PlannedWorkout[] {
  const have = new Map<string, number>()
  for (const w of existing) have.set(key(w, w.day), (have.get(key(w, w.day)) ?? 0) + 1)
  const copies: PlannedWorkout[] = []
  for (const w of source) {
    if (w.status === 'canceled') continue
    for (let k = 1; k <= weeks; k++) {
      const day = w.day.addDays(7 * k)
      if (notBefore !== undefined && day.compare(notBefore) < 0) continue
      const n = have.get(key(w, day)) ?? 0
      if (n > 0) { have.set(key(w, day), n - 1); continue }
      copies.push(new PlannedWorkout({
        title: w.title, day, exercises: w.exercises,
        ...(w.routineId !== undefined ? { routineId: w.routineId } : {}),
        ...(w.slot !== undefined ? { slot: w.slot } : {}),
      }))
    }
  }
  return copies
}
