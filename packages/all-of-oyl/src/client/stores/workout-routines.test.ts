import { describe, expect, it } from 'vitest'
import { InMemoryRepository, WorkoutRoutine } from '../../index.js'
import { effect } from '../reactive/effect.js'
import { createWorkoutRoutinesStore } from './workout-routines.js'

const routine = (name: string) => new WorkoutRoutine({ name, slug: name.toLowerCase().replace(/\W+/g, '_'), exercises: [{ name: 'Push-ups', sets: 3, target: { kind: 'reps', amount: 10 } }] })

describe('createWorkoutRoutinesStore', () => {
  it('hydrates sorted by name, from a preloaded list or the repo', async () => {
    const repo = new InMemoryRepository<WorkoutRoutine>()
    await repo.save(routine('Zeta'))
    const store = createWorkoutRoutinesStore(repo)
    await store.hydrate()
    expect(store.all().map((r) => r.name)).toEqual(['Zeta'])
    await store.hydrate([routine('B'), routine('A')])
    expect(store.all().map((r) => r.name)).toEqual(['A', 'B'])
  })

  it('save() adds or replaces by id, remove() drops it, and readers re-run', async () => {
    const store = createWorkoutRoutinesStore(new InMemoryRepository<WorkoutRoutine>())
    await store.hydrate([])
    let runs = 0
    effect(() => { store.all(); runs += 1 })
    const r = routine('Mine')
    await store.save(r)
    const renamed = new WorkoutRoutine({ id: r.id, name: 'Mine v2', slug: 'mine_v2', exercises: r.exercises })
    await store.save(renamed)
    expect(store.all().map((x) => x.name)).toEqual(['Mine v2'])
    expect(store.byId(r.id)?.name).toBe('Mine v2')
    await store.remove(r.id)
    expect(store.all()).toEqual([])
    expect(runs).toBeGreaterThanOrEqual(4)
  })
})
