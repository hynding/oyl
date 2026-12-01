import { DomainError } from '../core/domain-error.js'
import { Id } from '../core/id.js'
import { type PersistedMeta, metaFromJSON, metaToJSON } from '../core/persisted-meta.js'
import { NAME_MAX, assertSlug } from '../core/slug.js'
import { type Exercise, exerciseToJSON, parseExercise } from './exercise.js'

export type RoutineCategory = 'strength' | 'cardio' | 'mobility' | 'hiit' | 'other'
export const ROUTINE_CATEGORIES: readonly RoutineCategory[] = ['strength', 'cardio', 'mobility', 'hiit', 'other']

/**
 * A reusable workout ("Full-body strength A", "Couch to 5K — week 1"): a catalog entry
 * (public library or a person's private copy) holding an ordered list of exercises.
 * Planning one snapshots its exercises into a PlannedWorkout, so library edits never
 * rewrite a plan.
 */
export class WorkoutRoutine {
  readonly id: Id
  readonly name: string
  readonly slug: string
  readonly category: RoutineCategory
  readonly description?: string
  readonly exercises: readonly Exercise[]
  /** Repo-owned storage bookkeeping; outside the immutability rule. */
  meta?: PersistedMeta
  /** Tolerant reader: unknown JSON fields preserved through round-trips (e.g. `visibility`). Only ever spread into fresh object literals. */
  private readonly extra: Record<string, unknown>

  constructor(
    props: { id?: Id; name: string; slug: string; category?: RoutineCategory; description?: string; exercises: readonly Exercise[] },
    extra: Record<string, unknown> = {},
  ) {
    if (props.name.trim().length === 0) throw new DomainError('INVALID_QUANTITY', 'a routine needs a name')
    if (props.name.trim().length > NAME_MAX || props.slug.length > NAME_MAX) throw new DomainError('INVALID_QUANTITY', `a routine name can be at most ${NAME_MAX} characters`)
    if (props.exercises.length === 0) throw new DomainError('INVALID_QUANTITY', 'a routine needs at least one exercise')
    const category = props.category ?? 'other'
    if (!ROUTINE_CATEGORIES.includes(category)) throw new DomainError('MALFORMED_JSON', `unknown routine category: ${category}`)
    this.id = props.id ?? Id.create()
    this.name = props.name.trim()
    this.slug = assertSlug(props.slug)
    this.category = category
    if (props.description !== undefined && props.description.trim() !== '') this.description = props.description.trim()
    this.exercises = props.exercises.map((e) => parseExercise(e))
    this.extra = extra
  }

  toJSON(): Record<string, unknown> {
    return {
      ...this.extra,
      id: this.id,
      name: this.name,
      slug: this.slug,
      category: this.category,
      ...(this.description !== undefined ? { description: this.description } : {}),
      exercises: this.exercises.map(exerciseToJSON),
      ...(this.meta ? { meta: metaToJSON(this.meta) } : {}),
    }
  }

  static fromJSON(shape: unknown): WorkoutRoutine {
    if (typeof shape !== 'object' || shape === null) throw new DomainError('MALFORMED_JSON', 'not a WorkoutRoutine shape')
    const { id, name, slug, category, description, exercises, meta, ...extra } = shape as Record<string, unknown>
    if (
      typeof id !== 'string' || typeof name !== 'string' || typeof slug !== 'string' ||
      (category !== undefined && typeof category !== 'string') ||
      (description !== undefined && typeof description !== 'string') ||
      !Array.isArray(exercises)
    ) {
      throw new DomainError('MALFORMED_JSON', 'not a WorkoutRoutine shape')
    }
    let parsedId: Id
    try { parsedId = Id.of(id) } catch { throw new DomainError('MALFORMED_JSON', 'WorkoutRoutine has a malformed id') }
    const routine = new WorkoutRoutine(
      {
        id: parsedId, name, slug,
        ...(category !== undefined ? { category: category as RoutineCategory } : {}),
        ...(description !== undefined ? { description } : {}),
        exercises: exercises.map(parseExercise),
      },
      extra,
    )
    if (meta !== undefined) routine.meta = metaFromJSON(meta)
    return routine
  }
}
