import type { DayKey } from '../core/day-key.js'
import { DayRange } from '../core/day-range.js'
import type { PlannedWorkout } from './planned-workout.js'

/** The Monday–Sunday week holding `day`. */
export function weekOf(day: DayKey): DayRange {
  const start = day.addDays(1 - day.weekday())
  return DayRange.of(start, start.addDays(6))
}

export interface RepeatWeekResult {
  /** Fresh open copies to save, week by week in source order. */
  readonly copies: PlannedWorkout[]
  /** Target weeks left alone because they already hold a planned workout. */
  readonly plannedWeeks: number
  /** Target weeks whose copies would all fall before `notBefore`. */
  readonly pastWeeks: number
}

/**
 * Repeat a week of planned workouts into the next `weeks` weeks — but only into a week that
 * has **no** planned workout yet (open or done; canceled ones are hidden, so they don't count). Whole-week granularity keeps it
 * predictable: what the person removed or changed in an already-planned week stays as they
 * left it, and repeating twice adds nothing. Canceled sources aren't copied, and with
 * `notBefore` (today) no copy lands in the past (it would only show as overdue). Copies keep
 * title, slot, routine, exercises and any details a newer build stored.
 */
export function repeatWeek(source: readonly PlannedWorkout[], existing: readonly PlannedWorkout[], weeks: number, notBefore?: DayKey): RepeatWeekResult {
  let plannedWeeks = 0
  let pastWeeks = 0
  const live = source.filter((w) => w.status !== 'canceled')
  const start = live.length > 0 ? weekOf(live[0]!.day).start : undefined
  if (start === undefined) return { copies: [], plannedWeeks, pastWeeks }
  const copies: PlannedWorkout[] = []
  for (let k = 1; k <= weeks; k++) {
    const week = DayRange.of(start.addDays(7 * k), start.addDays(7 * k + 6))
    if (notBefore !== undefined && week.end.compare(notBefore) < 0) { pastWeeks++; continue }
    if (existing.some((w) => w.status !== 'canceled' && week.contains(w.day))) { plannedWeeks++; continue }
    const before = copies.length
    for (const w of live) {
      const day = w.day.addDays(7 * k)
      if (notBefore === undefined || day.compare(notBefore) >= 0) copies.push(w.copyTo(day))
    }
    if (copies.length === before) pastWeeks++ // only partly past, but every copy's day has gone
  }
  return { copies, plannedWeeks, pastWeeks }
}
