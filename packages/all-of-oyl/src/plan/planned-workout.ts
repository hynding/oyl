import type { DayKey } from '../core/day-key.js'
import { DomainError } from '../core/domain-error.js'
import { Id } from '../core/id.js'
import { Plan, parsePlanBase, planBaseJSON } from '../core/plan.js'
import { type Exercise, exerciseToJSON, parseExercise } from '../fitness/exercise.js'

/** When in the day a workout is meant to happen (exercise snacks come two or three a day). */
export type WorkoutSlot = 'morning' | 'midday' | 'evening'
export const WORKOUT_SLOTS: readonly WorkoutSlot[] = ['morning', 'midday', 'evening']

/** Tolerant read: a slot this build doesn't know (a newer build's) reads as "any time" rather than failing the row. */
const knownSlot = (s: unknown): s is WorkoutSlot => (WORKOUT_SLOTS as readonly unknown[]).includes(s)

/** A day's planned workouts in slot order (morning, midday, evening, then any time); stable otherwise. */
export function compareWorkouts(a: PlannedWorkout, b: PlannedWorkout): number {
  const rank = (w: PlannedWorkout) => (w.slot === undefined ? WORKOUT_SLOTS.length : WORKOUT_SLOTS.indexOf(w.slot))
  return rank(a) - rank(b)
}

/**
 * A workout planned for a day: a snapshot of exercises (usually from a routine, with the
 * person's adjustments). Fulfilled by the ActivitySession logged when it's marked done.
 * Its structured payload travels in `details` — the plan row's json column.
 */
export class PlannedWorkout extends Plan {
  /** Always equals `due`. */
  readonly day: DayKey
  readonly routineId?: Id
  readonly slot?: WorkoutSlot
  readonly exercises: readonly Exercise[]
  /** Tolerant reader: unknown JSON fields preserved through round-trips. Only ever spread into fresh object literals. */
  private readonly extra: Record<string, unknown>

  constructor(
    props: { id?: Id; title: string; day: DayKey; routineId?: Id; slot?: WorkoutSlot; exercises: readonly Exercise[] },
    extra: Record<string, unknown> = {},
  ) {
    const { day, routineId, slot, exercises, ...base } = props
    super('planned-workout', { ...base, due: day })
    if (exercises.length === 0) throw new DomainError('INVALID_QUANTITY', 'a planned workout needs at least one exercise')
    this.day = day
    if (routineId !== undefined) this.routineId = routineId
    if (slot !== undefined) {
      if (!WORKOUT_SLOTS.includes(slot)) throw new DomainError('MALFORMED_JSON', `unknown workout slot: ${String(slot)}`)
      this.slot = slot
    }
    this.exercises = exercises.map((e) => parseExercise(e))
    this.extra = extra
  }

  /** A fresh open copy on another day: same title, slot, routine, exercises and tolerated extras. */
  copyTo(day: DayKey): PlannedWorkout {
    return new PlannedWorkout(
      {
        title: this.title, day, exercises: this.exercises,
        ...(this.routineId !== undefined ? { routineId: this.routineId } : {}),
        ...(this.slot !== undefined ? { slot: this.slot } : {}),
      },
      this.extra,
    )
  }

  toJSON(): Record<string, unknown> {
    // Keys of `details` this build doesn't know (a newer build's slot, say) ride along.
    const { details: keptDetails, ...extra } = this.extra
    return {
      ...extra,
      ...planBaseJSON(this),
      details: {
        ...(typeof keptDetails === 'object' && keptDetails !== null ? keptDetails as Record<string, unknown> : {}),
        ...(this.routineId !== undefined ? { routineId: this.routineId } : {}),
        ...(this.slot !== undefined ? { slot: this.slot } : {}),
        exercises: this.exercises.map(exerciseToJSON),
      },
    }
  }

  static fromJSON(shape: unknown): PlannedWorkout {
    const base = parsePlanBase(shape, 'planned-workout')
    const { details, ...extra } = base.rest
    if (typeof details !== 'object' || details === null || base.due === undefined) {
      throw new DomainError('MALFORMED_JSON', 'not a planned-workout shape')
    }
    const { routineId, slot, exercises, ...otherDetails } = details as Record<string, unknown>
    if (!Array.isArray(exercises) || (routineId !== undefined && typeof routineId !== 'string')) {
      throw new DomainError('MALFORMED_JSON', 'not a planned-workout shape')
    }
    let parsedRoutineId: Id | undefined
    try { parsedRoutineId = routineId !== undefined ? Id.of(routineId) : undefined } catch {
      throw new DomainError('MALFORMED_JSON', 'planned-workout has a malformed routineId')
    }
    const plan = new PlannedWorkout(
      { id: base.id, title: base.title, day: base.due, ...(parsedRoutineId !== undefined ? { routineId: parsedRoutineId } : {}), ...(knownSlot(slot) ? { slot } : {}), exercises: exercises.map(parseExercise) },
      { ...extra, details: { ...otherDetails, ...(slot !== undefined && !knownSlot(slot) ? { slot } : {}) } },
    )
    plan.adoptBase(base)
    return plan
  }
}
