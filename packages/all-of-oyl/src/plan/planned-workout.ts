import type { DayKey } from '../core/day-key.js'
import { DomainError } from '../core/domain-error.js'
import { Id } from '../core/id.js'
import { Plan, parsePlanBase, planBaseJSON } from '../core/plan.js'
import { type Exercise, exerciseToJSON, parseExercise } from '../fitness/exercise.js'

/**
 * A workout planned for a day: a snapshot of exercises (usually from a routine, with the
 * person's adjustments). Fulfilled by the ActivitySession logged when it's marked done.
 * Its structured payload travels in `details` — the plan row's json column.
 */
export class PlannedWorkout extends Plan {
  /** Always equals `due`. */
  readonly day: DayKey
  readonly routineId?: Id
  readonly exercises: readonly Exercise[]
  /** Tolerant reader: unknown JSON fields preserved through round-trips. Only ever spread into fresh object literals. */
  private readonly extra: Record<string, unknown>

  constructor(
    props: { id?: Id; title: string; day: DayKey; routineId?: Id; exercises: readonly Exercise[] },
    extra: Record<string, unknown> = {},
  ) {
    const { day, routineId, exercises, ...base } = props
    super('planned-workout', { ...base, due: day })
    if (exercises.length === 0) throw new DomainError('INVALID_QUANTITY', 'a planned workout needs at least one exercise')
    this.day = day
    if (routineId !== undefined) this.routineId = routineId
    this.exercises = exercises.map((e) => parseExercise(e))
    this.extra = extra
  }

  toJSON(): Record<string, unknown> {
    return {
      ...this.extra,
      ...planBaseJSON(this),
      details: {
        ...(this.routineId !== undefined ? { routineId: this.routineId } : {}),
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
    const { routineId, exercises } = details as Record<string, unknown>
    if (!Array.isArray(exercises) || (routineId !== undefined && typeof routineId !== 'string')) {
      throw new DomainError('MALFORMED_JSON', 'not a planned-workout shape')
    }
    let parsedRoutineId: Id | undefined
    try { parsedRoutineId = routineId !== undefined ? Id.of(routineId) : undefined } catch {
      throw new DomainError('MALFORMED_JSON', 'planned-workout has a malformed routineId')
    }
    const plan = new PlannedWorkout(
      { id: base.id, title: base.title, day: base.due, ...(parsedRoutineId !== undefined ? { routineId: parsedRoutineId } : {}), exercises: exercises.map(parseExercise) },
      extra,
    )
    plan.adoptBase(base)
    return plan
  }
}
