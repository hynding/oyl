import { DomainError } from '../core/domain-error.js'

/** What one set aims for: a rep count, a hold/work time, or a distance (km). */
export type TargetKind = 'reps' | 'seconds' | 'distance'
/** The field a progression or an adjustment moves. */
export type ExerciseField = 'sets' | 'amount' | 'load' | 'restSeconds'

/**
 * One line of a workout: "3 × 10 push-ups", "4 × 30 s plank", "1 × 5 km run",
 * "5 × 5 squat @ 60 kg". Plain immutable data (stored as JSON inside a routine or a
 * planned workout). Storage is SI: load in kg, distance in km.
 */
export interface Exercise {
  readonly name: string
  readonly sets: number
  readonly target: { readonly kind: TargetKind; readonly amount: number }
  /** Kilograms per rep, when the exercise is loaded. */
  readonly load?: number
  readonly restSeconds?: number
  /** "Apply progression" adds `step` to `field` (reps/seconds/distance → `amount`, or `load`). */
  readonly progression?: { readonly field: 'amount' | 'load'; readonly step: number }
  /** A one-line how-to ("Squeeze the shoulder blades for 2 s"). */
  readonly cue?: string
  /** The target counts once per side (dead bugs, side planks). */
  readonly perSide?: true
}

/** Longest cue an exercise may carry, in visible characters. */
export const CUE_MAX = 200

const graphemes = (s: string): string[] =>
  typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((g) => g.segment) : Array.from(s)
const cutCue = (s: string): string => { const g = graphemes(s); return g.length <= CUE_MAX ? s : g.slice(0, CUE_MAX).join('').trim() }

const TARGET_KINDS: readonly TargetKind[] = ['reps', 'seconds', 'distance']
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const nonNegative = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0

/** Validate and normalize an exercise shape (throws MALFORMED_JSON / INVALID_QUANTITY). */
export function parseExercise(shape: unknown): Exercise {
  if (typeof shape !== 'object' || shape === null) throw new DomainError('MALFORMED_JSON', 'not an exercise shape')
  const { name, sets, target, load, restSeconds, progression, cue, perSide, ...unknown } = shape as Record<string, unknown>
  if (typeof name !== 'string' || name.trim() === '') throw new DomainError('MALFORMED_JSON', 'an exercise needs a name')
  if (typeof target !== 'object' || target === null) throw new DomainError('MALFORMED_JSON', `exercise "${name}" has no target`)
  const { kind, amount } = target as Record<string, unknown>
  if (!(TARGET_KINDS as readonly unknown[]).includes(kind)) throw new DomainError('MALFORMED_JSON', `exercise "${name}" has an unknown target kind`)
  if (!Number.isInteger(sets) || (sets as number) < 1) throw new DomainError('INVALID_QUANTITY', `exercise "${name}" needs a whole number of sets ≥ 1`)
  if (!positive(amount)) throw new DomainError('INVALID_QUANTITY', `exercise "${name}" needs a positive target`)
  if (load !== undefined && !nonNegative(load)) throw new DomainError('INVALID_QUANTITY', `exercise "${name}" has a negative load`)
  if (restSeconds !== undefined && !nonNegative(restSeconds)) throw new DomainError('INVALID_QUANTITY', `exercise "${name}" has a negative rest`)
  // Optional extras are read tolerantly — a stored row must never fail the boot over one:
  // a non-string cue or non-true perSide is dropped, a long cue is cut (by visible character,
  // so an emoji is never split into a lone surrogate or a stray joiner).
  const trimmedCue = typeof cue === 'string' ? cutCue(cue.trim().replace(/\s+/g, ' ')) : ''
  let parsedProgression: Exercise['progression']
  if (progression !== undefined) {
    const { field, step } = (progression ?? {}) as Record<string, unknown>
    if ((field !== 'amount' && field !== 'load') || !positive(step)) throw new DomainError('MALFORMED_JSON', `exercise "${name}" has a malformed progression`)
    parsedProgression = { field, step }
  }
  return {
    // Tolerant reader: keys a newer build added ride along untouched (see exerciseToJSON).
    ...unknown,
    name: name.trim(),
    sets: sets as number,
    target: { kind: kind as TargetKind, amount: amount as number },
    ...(load !== undefined ? { load: load as number } : {}),
    ...(restSeconds !== undefined ? { restSeconds: restSeconds as number } : {}),
    ...(parsedProgression !== undefined ? { progression: parsedProgression } : {}),
    ...(trimmedCue !== '' ? { cue: trimmedCue } : {}),
    ...(perSide === true ? { perSide: true as const } : {}),
  }
}

/** A JSON-ready copy (fixed key order, optional keys omitted). */
export function exerciseToJSON(e: Exercise): Record<string, unknown> {
  const known = new Set(['name', 'sets', 'target', 'load', 'restSeconds', 'progression', 'cue', 'perSide'])
  const unknown = Object.fromEntries(Object.entries(e).filter(([k]) => !known.has(k)))
  return {
    ...unknown,
    name: e.name,
    sets: e.sets,
    target: { kind: e.target.kind, amount: e.target.amount },
    ...(e.load !== undefined ? { load: e.load } : {}),
    ...(e.restSeconds !== undefined ? { restSeconds: e.restSeconds } : {}),
    ...(e.progression !== undefined ? { progression: { field: e.progression.field, step: e.progression.step } } : {}),
    ...(e.cue !== undefined ? { cue: e.cue } : {}),
    ...(e.perSide === true ? { perSide: true } : {}),
  }
}

/** Round away float drift from repeated steps (2 decimals is finer than any display). */
const tidy = (n: number) => Math.round(n * 100) / 100

/**
 * Move one field by `delta` (SI units), clamped to its floor: sets ≥ 1, the target stays
 * positive (one step above zero at worst), load and rest ≥ 0 (a load at 0 is dropped).
 */
export function adjustExercise(e: Exercise, field: ExerciseField, delta: number): Exercise {
  switch (field) {
    case 'sets':
      return { ...e, sets: Math.max(1, Math.round(e.sets + delta)) }
    case 'amount': {
      const next = tidy(e.target.amount + delta)
      return next > 0 ? { ...e, target: { ...e.target, amount: next } } : e
    }
    case 'load': {
      const next = tidy((e.load ?? 0) + delta)
      if (next <= 0) { const { load: _drop, ...rest } = e; return rest }
      return { ...e, load: next }
    }
    case 'restSeconds':
      return { ...e, restSeconds: Math.max(0, Math.round((e.restSeconds ?? 0) + delta)) }
  }
}

/** Apply the exercise's own progression once (unchanged when it has none). */
export function progressExercise(e: Exercise): Exercise {
  return e.progression ? adjustExercise(e, e.progression.field, e.progression.step) : e
}

/**
 * Rough minutes for a workout: per set, reps take ~3 s each, seconds are as given,
 * distance assumes 6 min/km (a per-side target counts twice); plus rest between sets. Rounded up to a whole minute (≥ 1).
 */
export function estimateMinutes(exercises: readonly Exercise[]): number {
  let seconds = 0
  for (const e of exercises) {
    const once = e.target.kind === 'reps' ? e.target.amount * 3 : e.target.kind === 'seconds' ? e.target.amount : e.target.amount * 360
    const work = e.perSide ? once * 2 : once
    seconds += e.sets * work + Math.max(0, e.sets - 1) * (e.restSeconds ?? 0)
  }
  return Math.max(1, Math.ceil(seconds / 60))
}
