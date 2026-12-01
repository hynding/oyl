import { describe, expect, it } from 'vitest'
import { InMemoryRepository, Activity } from '../../index.js'
import { createActivitiesStore } from './activities.js'
import { effect } from '../reactive/effect.js'

describe('activities-store', () => {
  it('adds and lists activities reactively, sorted by name', async () => {
    const store = createActivitiesStore((new InMemoryRepository() as any))
    const seen: string[][] = []
    effect(() => { seen.push(store.all().map((a) => a.name)) })
    await store.add(new Activity({ name: 'Run', slug: 'run' }))
    await store.add(new Activity({ name: 'Bike', slug: 'bike' }))
    expect(store.all().map((a) => a.name)).toEqual(['Bike', 'Run'])
    expect(seen.at(-1)).toEqual(['Bike', 'Run'])
  })

  it('hydrate(preloaded) skips the repo read; bySlug finds one', async () => {
    const repo = { list: async () => { throw new Error('must not read') } } as any
    const store = createActivitiesStore(repo)
    await store.hydrate([new Activity({ name: 'Walk', slug: 'walk' })])
    expect(store.bySlug('walk')?.name).toBe('Walk')
    expect(store.bySlug('swim')).toBeUndefined()
  })
})
