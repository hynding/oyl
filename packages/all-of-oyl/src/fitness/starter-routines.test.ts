import { describe, expect, it } from 'vitest'
import { starterRoutines } from './starter-routines.js'
import { WorkoutRoutine } from './workout-routine.js'

describe('starterRoutines', () => {
  it('is a public library of valid routines with stable, unique ids and slugs', () => {
    const lib = starterRoutines()
    expect(lib.length).toBeGreaterThanOrEqual(10)
    expect(new Set(lib.map((r) => r.id)).size).toBe(lib.length)
    expect(new Set(lib.map((r) => r.slug)).size).toBe(lib.length)
    expect(starterRoutines().map((r) => r.id)).toEqual(lib.map((r) => r.id))
    for (const r of lib) {
      const json = r.toJSON()
      expect(json['visibility'], r.name).toBe('public')
      expect(WorkoutRoutine.fromJSON(json).toJSON()).toEqual(json)
    }
  })

  it('covers every category and gives every exercise a progression step', () => {
    const lib = starterRoutines()
    expect(new Set(lib.map((r) => r.category))).toEqual(new Set(['strength', 'cardio', 'mobility', 'hiit']))
    for (const r of lib) for (const e of r.exercises) {
      if (r.category !== 'mobility') expect(e.progression, `${r.name}: ${e.name}`).toBeDefined()
    }
  })
})
