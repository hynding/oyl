import type { Units } from '../user/user.js'
import type { WorkoutSlot } from '../plan/planned-workout.js'
import { adjustExercise, type Exercise, type ExerciseField } from '../fitness/exercise.js'
import { formatAmount, fromEntry, toDisplay, unitLabel } from './units.js'

/** "30 s", "2 min", "1 min 30 s". */
export function formatSeconds(s: number): string {
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  const rest = Math.round(s - m * 60)
  return rest === 0 ? `${m} min` : `${m} min ${rest} s`
}

/** One set's target: "10 reps", "30 s", "5 km" / "3.11 mi". */
export function exerciseTarget(e: Exercise, units?: Units): string {
  const { kind, amount } = e.target
  const side = e.perSide ? ' per side' : ''
  if (kind === 'reps') return `${amount} rep${amount === 1 ? '' : 's'}${side}`
  if (kind === 'seconds') return `${formatSeconds(amount)}${side}`
  return `${formatAmount(amount, 'distance', units)}${side}`
}

const SLOT_LABELS: Record<WorkoutSlot, string> = { morning: 'Morning', midday: 'Midday', evening: 'Evening' }

/** "Morning", "Midday", "Evening", or "Any time" for an unslotted workout. */
export function slotLabel(slot: WorkoutSlot | undefined): string {
  return slot === undefined ? 'Any time' : SLOT_LABELS[slot]
}

/** A planned workout's row label: "Morning · Y-T-W raises" (just the title when unslotted). */
export function workoutLabel(w: { readonly title: string; readonly slot?: WorkoutSlot }): string {
  return w.slot === undefined ? w.title : `${SLOT_LABELS[w.slot]} · ${w.title}`
}

/** "3 × 8 reps @ 40 kg · rest 90 s" (load and rest only when set). */
export function exerciseSummary(e: Exercise, units?: Units): string {
  const load = e.load !== undefined ? ` @ ${formatAmount(e.load, 'weight', units)}` : ''
  const rest = e.restSeconds ? ` · rest ${formatSeconds(e.restSeconds)}` : ''
  return `${e.sets} × ${exerciseTarget(e, units)}${load}${rest}`
}

/** "Back squat: 3 × 8 reps @ 40 kg". */
export function exerciseLine(e: Exercise, units?: Units): string {
  return `${e.name}: ${exerciseSummary(e, units)}`
}

/**
 * One stepper tap, in the person's display unit: sets ±1, reps ±1, seconds ±5, distance
 * ±0.5 km / ±0.25 mi, load ±2.5 kg / ±5 lb, rest ±15 s. Distance and load step on the
 * display grid (so lb stay round in imperial) and are stored back in SI.
 */
export function stepExercise(e: Exercise, field: ExerciseField, direction: 1 | -1, units?: Units): Exercise {
  const imperial = units === 'imperial'
  if (field === 'sets') return adjustExercise(e, 'sets', direction)
  if (field === 'restSeconds') return adjustExercise(e, 'restSeconds', 15 * direction)
  if (field === 'amount') {
    if (e.target.kind === 'reps') return adjustExercise(e, 'amount', direction)
    if (e.target.kind === 'seconds') return adjustExercise(e, 'amount', 5 * direction)
    return onGrid(e, 'amount', e.target.amount, 'distance', imperial ? 0.25 : 0.5, direction, units)
  }
  return onGrid(e, 'load', e.load ?? 0, 'weight', imperial ? 5 : 2.5, direction, units)
}

function onGrid(e: Exercise, field: 'amount' | 'load', si: number, dim: 'distance' | 'weight', step: number, direction: 1 | -1, units?: Units): Exercise {
  const shown = toDisplay(si, dim, units)
  // Snap to the grid first (a 22.68 kg load shows as 50 lb): next step from the nearest grid point.
  const snapped = Math.round(shown / step) * step
  // Within a twentieth of a step counts as on the grid (kg are stored to 2 dp: 90 lb → 89.99).
  const next = Math.abs(snapped - shown) > step / 20 && Math.sign(snapped - shown) === direction ? snapped : snapped + direction * step
  const target = fromEntry(Math.max(0, next), dim, units)
  return adjustExercise(e, field, target - si)
}

/** The stepper's unit label for a field ("reps", "s", "km"/"mi", "kg"/"lb"). */
export function stepperUnit(e: Exercise, field: ExerciseField, units?: Units): string {
  if (field === 'sets') return 'sets'
  if (field === 'restSeconds') return 's rest'
  if (field === 'load') return unitLabel('weight', units)
  return e.target.kind === 'reps' ? 'reps' : e.target.kind === 'seconds' ? 's' : unitLabel('distance', units)
}
