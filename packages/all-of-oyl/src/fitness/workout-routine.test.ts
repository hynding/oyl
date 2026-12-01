import { describe, expect, it } from 'vitest'
import { WorkoutRoutine } from './workout-routine.js'
import { DomainError } from '../core/domain-error.js'

const exercises = [{ name: 'Push-ups', sets: 3, target: { kind: 'reps' as const, amount: 10 } }]
const code = (fn: () => unknown) => { try { fn(); return undefined } catch (e) { return (e as DomainError).code } }

describe('WorkoutRoutine', () => {
  it('round-trips through JSON, preserving unknown fields like visibility', () => {
    const r = new WorkoutRoutine({ name: 'Upper body', slug: 'upper_body', category: 'strength', description: 'Quick one', exercises })
    const back = WorkoutRoutine.fromJSON({ ...r.toJSON(), visibility: 'public' })
    expect(back.toJSON()).toEqual({ ...r.toJSON(), visibility: 'public' })
    expect(back.exercises[0]!.target.amount).toBe(10)
  })

  it('defaults the category to other and drops a blank description', () => {
    const r = new WorkoutRoutine({ name: 'Stretch', slug: 'stretch', description: '  ', exercises })
    expect(r.category).toBe('other')
    expect('description' in r.toJSON()).toBe(false)
  })

  it('rejects an empty routine, an unknown category, a bad slug and malformed exercises', () => {
    expect(code(() => new WorkoutRoutine({ name: 'x', slug: 'x', exercises: [] }))).toBe('INVALID_QUANTITY')
    expect(code(() => new WorkoutRoutine({ name: 'x'.repeat(121), slug: 'x', exercises }))).toBe('INVALID_QUANTITY')
    expect(code(() => new WorkoutRoutine({ name: 'x', slug: 'x'.repeat(121), exercises }))).toBe('INVALID_QUANTITY')
    expect(code(() => new WorkoutRoutine({ name: 'x', slug: 'x', category: 'yoga' as never, exercises }))).toBe('MALFORMED_JSON')
    expect(code(() => new WorkoutRoutine({ name: 'x', slug: 'Not A Slug', exercises }))).toBeDefined()
    expect(code(() => WorkoutRoutine.fromJSON({ id: 'nope', name: 'x', slug: 'x', exercises }))).toBe('MALFORMED_JSON')
    expect(code(() => WorkoutRoutine.fromJSON({ id: '00000000-0000-4000-8000-000000000001', name: 'x', slug: 'x', exercises: [{ name: 'bad' }] }))).toBe('MALFORMED_JSON')
  })
})
