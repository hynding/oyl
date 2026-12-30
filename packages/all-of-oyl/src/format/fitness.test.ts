import { describe, expect, it } from 'vitest'
import type { Exercise } from '../fitness/exercise.js'
import { exerciseLine, exerciseSummary, exerciseTarget, formatSeconds, slotLabel, workoutLabel, stepExercise, stepperUnit } from './fitness.js'

const squat: Exercise = { name: 'Back squat', sets: 3, target: { kind: 'reps', amount: 8 }, load: 40, restSeconds: 90 }
const run: Exercise = { name: 'Run', sets: 1, target: { kind: 'distance', amount: 5 } }
const plank: Exercise = { name: 'Plank', sets: 3, target: { kind: 'seconds', amount: 30 } }

describe('exercise formatting', () => {
  it('summarizes sets × target, load and rest in the person’s units', () => {
    expect(exerciseLine(squat)).toBe('Back squat: 3 × 8 reps @ 40 kg · rest 1 min 30 s')
    expect(exerciseSummary(squat, 'imperial')).toBe('3 × 8 reps @ 88.2 lb · rest 1 min 30 s')
    expect(exerciseSummary(run, 'imperial')).toBe('1 × 3.11 mi')
    expect(exerciseSummary(plank)).toBe('3 × 30 s')
    expect(formatSeconds(120)).toBe('2 min')
  })

  it('says "per side" when the target counts once per side', () => {
    expect(exerciseSummary({ ...plank, sets: 2, target: { kind: 'seconds', amount: 20 }, perSide: true })).toBe('2 × 20 s per side')
    expect(exerciseTarget({ ...squat, perSide: true })).toBe('8 reps per side')
  })

  it('names a slot and labels a planned workout with it', () => {
    expect(slotLabel('morning')).toBe('Morning')
    expect(slotLabel(undefined)).toBe('Any time')
    expect(workoutLabel({ title: 'Y-T-W raises', slot: 'midday' })).toBe('Midday · Y-T-W raises')
    expect(workoutLabel({ title: 'Easy run' })).toBe('Easy run')
  })
})

describe('stepExercise', () => {
  it('steps reps, seconds, sets and rest by fixed amounts', () => {
    expect(stepExercise(squat, 'amount', 1).target.amount).toBe(9)
    expect(stepExercise(plank, 'amount', -1).target.amount).toBe(25)
    expect(stepExercise(squat, 'sets', 1).sets).toBe(4)
    expect(stepExercise(squat, 'restSeconds', -1).restSeconds).toBe(75)
  })

  it('steps load by 2.5 kg, or 5 lb on the lb grid when imperial (stored in kg)', () => {
    expect(stepExercise(squat, 'load', 1).load).toBe(42.5)
    const up = stepExercise(squat, 'load', 1, 'imperial') // 88.2 lb → 90 lb
    expect(Math.round(up.load! * 2.2046226218 * 10) / 10).toBe(90)
    const again = stepExercise(up, 'load', 1, 'imperial')
    expect(Math.round(again.load! * 2.2046226218 * 10) / 10).toBe(95)
    const down = stepExercise(up, 'load', -1, 'imperial')
    expect(Math.round(down.load! * 2.2046226218 * 10) / 10).toBe(85)
  })

  it('steps distance by 0.5 km or 0.25 mi, and a bodyweight exercise can gain a load', () => {
    expect(stepExercise(run, 'amount', 1).target.amount).toBe(5.5)
    const mi = stepExercise(run, 'amount', -1, 'imperial') // 3.107 mi → 3 mi
    expect(Math.round((mi.target.amount / 1.609344) * 100) / 100).toBe(3)
    expect(stepExercise(plank, 'load', 1).load).toBe(2.5)
    expect('load' in stepExercise({ ...plank, load: 2.5 }, 'load', -1)).toBe(false)
  })

  it('labels each stepper with its unit', () => {
    expect(stepperUnit(squat, 'load', 'imperial')).toBe('lb')
    expect(stepperUnit(run, 'amount', 'imperial')).toBe('mi')
    expect(stepperUnit(plank, 'amount')).toBe('s')
  })
})
