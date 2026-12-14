import { describe, expect, it } from 'vitest'
import { CUE_MAX, adjustExercise, estimateMinutes, exerciseToJSON, parseExercise, progressExercise, type Exercise } from './exercise.js'
import { DomainError } from '../core/domain-error.js'

const pushups: Exercise = { name: 'Push-ups', sets: 3, target: { kind: 'reps', amount: 10 }, restSeconds: 60, progression: { field: 'amount', step: 1 } }
const squat: Exercise = { name: 'Squat', sets: 5, target: { kind: 'reps', amount: 5 }, load: 60, restSeconds: 120, progression: { field: 'load', step: 2.5 } }

const code = (fn: () => unknown) => { try { fn(); return undefined } catch (e) { return (e as DomainError).code } }

describe('parseExercise / exerciseToJSON', () => {
  it('round-trips, trimming the name and omitting absent optionals', () => {
    expect(parseExercise(exerciseToJSON(squat))).toEqual(squat)
    const plank = parseExercise({ name: '  Plank ', sets: 3, target: { kind: 'seconds', amount: 30 } })
    expect(plank).toEqual({ name: 'Plank', sets: 3, target: { kind: 'seconds', amount: 30 } })
    expect(Object.keys(exerciseToJSON(plank))).toEqual(['name', 'sets', 'target'])
  })

  it('rejects malformed shapes and impossible quantities', () => {
    expect(code(() => parseExercise(null))).toBe('MALFORMED_JSON')
    expect(code(() => parseExercise({ name: '', sets: 1, target: { kind: 'reps', amount: 1 } }))).toBe('MALFORMED_JSON')
    expect(code(() => parseExercise({ name: 'x', sets: 1, target: { kind: 'laps', amount: 1 } }))).toBe('MALFORMED_JSON')
    expect(code(() => parseExercise({ name: 'x', sets: 0, target: { kind: 'reps', amount: 1 } }))).toBe('INVALID_QUANTITY')
    expect(code(() => parseExercise({ name: 'x', sets: 1.5, target: { kind: 'reps', amount: 1 } }))).toBe('INVALID_QUANTITY')
    expect(code(() => parseExercise({ name: 'x', sets: 1, target: { kind: 'reps', amount: 0 } }))).toBe('INVALID_QUANTITY')
    expect(code(() => parseExercise({ name: 'x', sets: 1, target: { kind: 'reps', amount: 1 }, load: -1 }))).toBe('INVALID_QUANTITY')
    expect(code(() => parseExercise({ name: 'x', sets: 1, target: { kind: 'reps', amount: 1 }, progression: { field: 'sets', step: 1 } }))).toBe('MALFORMED_JSON')
  })
})

describe('cue and perSide', () => {
  it('round-trips a trimmed cue and perSide, dropping an empty cue and a false perSide', () => {
    const e = parseExercise({ name: 'Dead bugs', sets: 2, target: { kind: 'reps', amount: 8 }, cue: '  Keep the low back down ', perSide: true })
    expect(e.cue).toBe('Keep the low back down')
    expect(e.perSide).toBe(true)
    expect(parseExercise(exerciseToJSON(e))).toEqual(e)
    const plain = parseExercise({ name: 'x', sets: 1, target: { kind: 'reps', amount: 1 }, cue: '  ', perSide: false })
    expect(Object.keys(exerciseToJSON(plain))).toEqual(['name', 'sets', 'target'])
  })

  it('reads odd extras tolerantly: drops a non-string cue or non-boolean perSide, cuts an over-long cue by visible character', () => {
    const base = { name: 'x', sets: 1, target: { kind: 'reps', amount: 1 } }
    expect(parseExercise({ ...base, cue: null, perSide: 'yes' })).toEqual(base)
    const emoji = parseExercise({ ...base, cue: 'a'.repeat(CUE_MAX - 1) + '💪💪' }).cue!
    expect(Array.from(emoji)).toHaveLength(CUE_MAX) // 199 a + one 💪
    expect(emoji.endsWith('💪')).toBe(true)
    const family = parseExercise({ ...base, cue: 'a'.repeat(CUE_MAX - 1) + '👨‍👩‍👧' + 'b' }).cue!
    expect(family.endsWith('👨‍👩‍👧')).toBe(true)
    // A stored row is never refused for a long cue (one bad row would fail the whole boot): it is cut.
    expect(parseExercise({ ...base, cue: 'a'.repeat(CUE_MAX + 5) }).cue).toHaveLength(CUE_MAX)
  })

  it('keeps unknown keys (a newer build\'s fields) through parse, adjust and serialize', () => {
    const e = parseExercise({ name: 'Rows', sets: 2, target: { kind: 'reps', amount: 8 }, tempo: '3-1-1' })
    expect(exerciseToJSON(adjustExercise(e, 'sets', 1))).toMatchObject({ sets: 3, tempo: '3-1-1' })
  })

  it('survives adjustments', () => {
    const e = parseExercise({ name: 'Bird-dogs', sets: 2, target: { kind: 'reps', amount: 8 }, cue: 'Pause 2 s', perSide: true })
    expect(adjustExercise(e, 'amount', 1)).toMatchObject({ cue: 'Pause 2 s', perSide: true, target: { amount: 9 } })
  })
})

describe('adjustExercise', () => {
  it('steps sets, target, load and rest', () => {
    expect(adjustExercise(pushups, 'sets', 1).sets).toBe(4)
    expect(adjustExercise(pushups, 'amount', -2).target.amount).toBe(8)
    expect(adjustExercise(squat, 'load', 2.5).load).toBe(62.5)
    expect(adjustExercise(pushups, 'restSeconds', 15).restSeconds).toBe(75)
  })

  it('clamps at the floors: sets ≥ 1, target stays positive, rest ≥ 0, load at 0 is dropped', () => {
    expect(adjustExercise({ ...pushups, sets: 1 }, 'sets', -1).sets).toBe(1)
    expect(adjustExercise({ ...pushups, target: { kind: 'reps', amount: 1 } }, 'amount', -1).target.amount).toBe(1)
    expect(adjustExercise({ ...pushups, restSeconds: 10 }, 'restSeconds', -15).restSeconds).toBe(0)
    expect('load' in adjustExercise({ ...squat, load: 2.5 }, 'load', -2.5)).toBe(false)
    expect(adjustExercise(pushups, 'load', 5).load).toBe(5) // adds a load to a bodyweight exercise
  })

  it('keeps repeated fractional steps free of float drift', () => {
    let e: Exercise = { name: 'Run', sets: 1, target: { kind: 'distance', amount: 1 } }
    for (let i = 0; i < 10; i++) e = adjustExercise(e, 'amount', 0.1)
    expect(e.target.amount).toBe(2)
  })
})

describe('progressExercise', () => {
  it('applies the exercise’s own step once, and leaves one without a progression alone', () => {
    expect(progressExercise(pushups).target.amount).toBe(11)
    expect(progressExercise(squat).load).toBe(62.5)
    const plain: Exercise = { name: 'Walk', sets: 1, target: { kind: 'distance', amount: 2 } }
    expect(progressExercise(plain)).toBe(plain)
  })
})

describe('estimateMinutes', () => {
  it('sums work and rest between sets, rounding up to a whole minute', () => {
    // push-ups: 3 × 30 s + 2 × 60 s rest = 210 s; squat: 5 × 15 s + 4 × 120 s = 555 s → 765 s → 13 min
    expect(estimateMinutes([pushups, squat])).toBe(13)
    expect(estimateMinutes([{ name: 'Run', sets: 1, target: { kind: 'distance', amount: 5 } }])).toBe(30)
    expect(estimateMinutes([{ name: 'Hold', sets: 1, target: { kind: 'seconds', amount: 5 } }])).toBe(1)
    // per side doubles the work: 2 × (2 × 40 s) + 30 s rest = 190 s → 4 min (not 2 × 40 + 30 = 110 s → 2)
    expect(estimateMinutes([{ name: 'Side plank', sets: 2, target: { kind: 'seconds', amount: 40 }, restSeconds: 30, perSide: true }])).toBe(4)
  })
})
