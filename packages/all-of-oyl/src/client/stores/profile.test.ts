import { describe, expect, it, beforeEach } from 'vitest'
import { User, InMemoryRepository } from '../../index.js'
import { memoryStorage } from '../storage/memory-storage-fake.js'
import { createProfileStore, resolveTimezone } from './profile.js'

let storage = memoryStorage()
beforeEach(() => { storage = memoryStorage() })

/** Conformant in-memory repos for the profile store (server repos don't round-trip locally). */
function makeRepos(): any {
  return { users: new InMemoryRepository() }
}

describe('resolveTimezone', () => {
  it('prefers the profile timezone, falls back to the browser tz', () => {
    const u = new User({ displayName: 'A', timezone: 'Asia/Tokyo', defaultCurrency: 'USD' })
    expect(resolveTimezone(u, 'UTC')).toBe('Asia/Tokyo')
    expect(resolveTimezone(null, 'America/New_York')).toBe('America/New_York')
  })
})

describe('createProfileStore', () => {
  it('load() is null when no user record exists', async () => {
    const repos = makeRepos()
    const store = createProfileStore(repos, storage)
    await store.load()
    expect(store.profile.get()).toBe(null)
  })

  it('save() creates a record, pins its id, and load() reads it back', async () => {
    const repos = makeRepos()
    const store = createProfileStore(repos, storage)
    await store.save({ displayName: 'Avery', timezone: 'Asia/Tokyo', defaultCurrency: 'USD' })
    expect(store.profile.get()?.timezone).toBe('Asia/Tokyo')
    expect(storage.getItem('oyl/profile-id')).toBe(store.profile.get()?.id)

    const store2 = createProfileStore(repos, storage)
    await store2.load()
    expect(store2.profile.get()?.displayName).toBe('Avery')
  })

  it('save() merges a patch onto the existing record', async () => {
    const repos = makeRepos()
    const store = createProfileStore(repos, storage)
    await store.save({ displayName: 'Avery', timezone: 'UTC', defaultCurrency: 'USD' })
    await store.save({ weightKg: 80, units: 'metric' })
    expect(store.profile.get()?.weightKg).toBe(80)
    expect(store.profile.get()?.displayName).toBe('Avery') // preserved
  })
})

describe('createProfileStore — boot without a profile request', () => {
  it('restore() reads back the last loaded/saved profile from storage, with no repo read', async () => {
    const repos = makeRepos()
    await createProfileStore(repos, storage).save({ displayName: 'A', timezone: 'Asia/Tokyo', units: 'imperial' })
    const store = createProfileStore({ users: { list: () => { throw new Error('no network at boot') } } } as any, storage)
    store.restore()
    expect(store.profile.get()?.timezone).toBe('Asia/Tokyo')
    expect(store.profile.get()?.units).toBe('imperial')
  })

  it('restore() is null with nothing cached, and ignores a corrupt snapshot', () => {
    const store = createProfileStore(makeRepos(), storage)
    store.restore()
    expect(store.profile.get()).toBe(null)
    storage.setItem('oyl/profile', '{not json')
    store.restore()
    expect(store.profile.get()).toBe(null)
  })

  it('adopt(rows) takes the bootstrap list like load() and refreshes the snapshot', () => {
    const store = createProfileStore(makeRepos(), storage)
    const u = new User({ displayName: 'B', timezone: 'Europe/Paris', defaultCurrency: 'EUR' })
    store.adopt([u])
    expect(store.profile.get()?.id).toBe(u.id)
    const again = createProfileStore(makeRepos(), storage)
    again.restore()
    expect(again.profile.get()?.timezone).toBe('Europe/Paris')
  })

  it('clear() forgets the snapshot, so restore() is null afterwards', async () => {
    const store = createProfileStore(makeRepos(), storage)
    await store.save({ displayName: 'C', weightKg: 80 })
    store.clear()
    expect(store.profile.get()).toBe(null)
    store.restore()
    expect(store.profile.get()).toBe(null)
  })

  it('adopt([]) (no profile on the server) also forgets a stale snapshot', async () => {
    const store = createProfileStore(makeRepos(), storage)
    await store.save({ displayName: 'D', timezone: 'Asia/Tokyo' })
    store.adopt([])
    store.restore()
    expect(store.profile.get()).toBe(null)
  })

  it('save() with no profile in hand reads the server copy first and builds on it', async () => {
    const repos = makeRepos()
    await createProfileStore(repos, memoryStorage()).save({ displayName: 'Steve', timezone: 'UTC', weightKg: 80, location: 'Here' })
    const fresh = createProfileStore(repos, storage) // new device: nothing loaded, no snapshot
    await fresh.save({ timezone: 'Asia/Tokyo', units: 'imperial' })
    const all = await repos.users.list()
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ displayName: 'Steve', timezone: 'Asia/Tokyo', units: 'imperial', weightKg: 80, location: 'Here' })
  })

  it('save() fails rather than overwrite when the server copy cannot be read', async () => {
    const repos = { users: { list: async () => { throw new Error('offline') }, save: async (u: User) => u } } as any
    const store = createProfileStore(repos, storage)
    await expect(store.save({ timezone: 'UTC' })).rejects.toThrow('offline')
  })

  it('a key present as undefined in the patch clears that field', async () => {
    const store = createProfileStore(makeRepos(), storage)
    await store.save({ displayName: 'E', weightKg: 80 })
    await store.save({ weightKg: undefined })
    expect(store.profile.get()?.weightKg).toBeUndefined()
    expect(store.profile.get()?.displayName).toBe('E')
  })
})
