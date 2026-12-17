import { describe, expect, it, vi } from 'vitest'
import { makeRepositories, createFlusher, PATH_BY_COLLECTION, fallbackId, decodeBootstrap } from './bootstrap.js'
import { Note, Consumption, Consumable, Transaction, Account, Budget, Money, Measurement, ActivitySession, Quantity, Id, Goal, entitiesByKind, manualConnectivity, Task, DayKey, User, Activity, Document } from '../../index.js'
import type { ApiClient } from '../../index.js'
import { OUTBOX_KEY } from './keys.js'
import { createWriteOutbox } from '../../core/write-outbox.js'
import { memoryStorage } from './memory-storage-fake.js'

const fakeStorage = () => memoryStorage()

function fakeApi(): ApiClient & { calls: any[] } {
  const calls: any[] = []
  return {
    calls,
    find: async (path) => { calls.push({ op: 'find', path }); return { data: [], meta: {} } },
    findOne: async () => undefined,
    create: async (path, data) => { calls.push({ op: 'create', path, data }); return data },
    update: async (path, id, data) => { calls.push({ op: 'update', path, id, data }); return data },
    remove: async (path, id) => { calls.push({ op: 'remove', path, id }) },
    bootstrap: async () => { calls.push({ op: 'bootstrap' }); return undefined },
  }
}

describe('makeRepositories (online-first)', () => {
  it('builds a server personal repo per personal entity and a catalog client per catalog entity', () => {
    const { repos, catalogs } = makeRepositories(fakeStorage() as any, { api: fakeApi() })
    for (const name of entitiesByKind('personal')) {
      expect(typeof repos[name]?.list).toBe('function')
      expect(typeof repos[name]?.save).toBe('function')
    }
    for (const name of entitiesByKind('catalog')) {
      expect(typeof catalogs[name]?.search).toBe('function')
      expect(typeof catalogs[name]?.list).toBe('function')
    }
  })

  // lifeAreas has no Strapi content-type yet — its repo/catalog must never hit the
  // network (a live client would 404 /api/life-areas on every refresh).
  it('lifeAreas (unbacked catalog) reads resolve empty without any network call', async () => {
    const api = fakeApi()
    const { repos, catalogs } = makeRepositories(fakeStorage() as any, { api })
    await expect(repos.lifeAreas.list()).resolves.toEqual([])
    await expect(catalogs.lifeAreas?.list()).resolves.toEqual([])
    await expect(catalogs.lifeAreas?.search('x')).resolves.toEqual([])
    expect(api.calls.filter((c) => c.op === 'find')).toEqual([])
  })

  // An unbacked catalog create must NOT enqueue — the flusher stops at the first
  // failure, so a forever-404 mutation would wedge the whole outbox drain.
  it('lifeAreas (unbacked catalog) create does not enqueue to the outbox', async () => {
    const storage = fakeStorage()
    const { catalogs, outbox } = makeRepositories(storage as any, { api: fakeApi() })
    catalogs.lifeAreas?.create({ id: 'la-1', name: 'Health' } as any)
    expect(outbox.size()).toBe(0)
  })

  it('notes save enqueues to the outbox (no network)', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    // Offline: the save path itself only enqueues; the flusher (not save) hits the network.
    const { repos } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(false) })
    await repos.notes.save(new Note({ occurredAt: new Date('2026-06-10T16:00:00Z'), text: 'hi' }))
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({ entity: PATH_BY_COLLECTION.notes, op: 'save' })
    expect(api.calls).toHaveLength(0) // writes never hit the network directly
  })

  it('consumptions save enqueues to the outbox (no network)', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const consumable = new Consumable({ name: 'Oats', facts: { calories: 150, protein: 5, totalCarbohydrate: 27, totalFat: 3 } })
    const { repos } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(false) })
    await repos.consumptions.save(new Consumption({ occurredAt: new Date('2026-06-10T16:00:00Z'), consumable: { id: consumable.id, nutrients: consumable.facts } }))
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({ entity: PATH_BY_COLLECTION.consumptions, op: 'save' })
    expect(api.calls).toHaveLength(0)
  })

  it('consumptions read path injects kind so a kind-less Strapi row decodes to a Consumption', async () => {
    const api = fakeApi()
    // A real Strapi relational row: numeric id + recordId (the domain id), NO `kind` discriminant.
    // The per-kind codec is Consumption.fromJSON, whose parseEntryBase validates kind === 'consumption',
    // so bootstrap must inject it via ROW_KIND_BY_COLLECTION.consumptions → strapiRowToShape(row, { kind }).
    const row = {
      id: 7,
      recordId: '11111111-1111-4111-8111-111111111111',
      occurredAt: '2026-06-10T16:00:00.000Z',
      servings: 1,
      nutrients: { calories: 150 },
    }
    api.find = async () => ({ data: [row], meta: {} })
    const { repos } = makeRepositories(fakeStorage() as any, { api, connectivity: manualConnectivity(false) })
    const list = await repos.consumptions.list()
    expect(list).toHaveLength(1)
    expect(list[0]).toBeInstanceOf(Consumption)
    expect(list[0].id).toBe(row.recordId)
    expect(list[0].nutrients.calories).toBe(150)
  })

  it('transactions read path injects kind so a kind-less Strapi row decodes to a Transaction', async () => {
    const api = fakeApi()
    // A real Strapi relational row: numeric id + recordId (the domain id), NO `kind` discriminant.
    // The per-kind codec is Transaction.fromJSON, whose parseEntryBase validates kind === 'transaction',
    // so bootstrap must inject it via ROW_KIND_BY_COLLECTION.transactions → strapiRowToShape(row, { kind }).
    // minor is ALREADY a number here — sanitizeMoney coercion runs server-side in the Strapi controller.
    const recordId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const row = {
      id: 7,
      recordId,
      occurredAt: '2026-06-10T16:00:00.000Z',
      category: 'groceries',
      direction: 'expense',
      amount: { minor: 1500, currency: 'USD', exponent: 2 },
      accountId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    }
    api.find = async () => ({ data: [row], meta: {} })
    const { repos } = makeRepositories(fakeStorage() as any, { api, connectivity: manualConnectivity(false) })
    const list = await repos.transactions.list()
    expect(list).toHaveLength(1)
    expect(list[0]).toBeInstanceOf(Transaction)
    expect(list[0].id).toBe(recordId)
    expect(list[0].amount.minor).toBe(1500)
  })

  it('accounts save enqueues to the outbox (no network)', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const { repos } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(false) })
    await repos.accounts.save(new Account({ name: 'Checking', currency: 'USD' }))
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({ entity: PATH_BY_COLLECTION.accounts, op: 'save' })
    expect(api.calls).toHaveLength(0)
  })

  it('budgets save enqueues to the outbox (no network)', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const { repos } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(false) })
    await repos.budgets.save(new Budget({ category: 'groceries', limit: Money.of(10000, 'USD', 2) }))
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({ entity: PATH_BY_COLLECTION.budgets, op: 'save' })
    expect(api.calls).toHaveLength(0)
  })

  it('activitySessions read path injects kind so a kind-less Strapi row decodes to an ActivitySession', async () => {
    const api = fakeApi()
    // A real Strapi relational row: numeric id + recordId (the domain id), NO `kind` discriminant.
    // The per-kind codec is ActivitySession.fromJSON, whose parseEntryBase validates kind === 'activity-session',
    // so bootstrap must inject it via ROW_KIND_BY_COLLECTION.activitySessions → strapiRowToShape(row, { kind }).
    // amounts are NUMBERS — Strapi float, no coercion needed.
    const recordId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const activityId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    const row = {
      id: 7,
      recordId,
      occurredAt: '2026-06-10T16:00:00.000Z',
      activityId,
      slug: 'run',
      quantities: [{ amount: 30, unit: 'minutes' }, { amount: 5, unit: 'km' }],
    }
    api.find = async () => ({ data: [row], meta: {} })
    const { repos } = makeRepositories(fakeStorage() as any, { api, connectivity: manualConnectivity(false) })
    const list = await repos.activitySessions.list()
    expect(list).toHaveLength(1)
    expect(list[0]).toBeInstanceOf(ActivitySession)
    expect(list[0].id).toBe(recordId)
    expect(list[0].slug).toBe('run')
    expect(list[0].quantities).toHaveLength(2)
    expect(list[0].quantities[0].amount).toBe(30)
    expect(list[0].quantities[0].unit).toBe('minutes')
    expect(list[0].quantities[1].amount).toBe(5)
    expect(list[0].quantities[1].unit).toBe('km')
  })

  it('activitySessions save enqueues to the outbox (no network)', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const { repos } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(false) })
    await repos.activitySessions.save(new ActivitySession({ occurredAt: new Date('2026-06-10T16:00:00Z'), activity: { id: Id.create(), slug: 'run' }, quantities: [Quantity.of(30, 'minutes')] }))
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({ entity: PATH_BY_COLLECTION.activitySessions, op: 'save' })
    expect(api.calls).toHaveLength(0)
  })

  it('measurements read path injects kind so a kind-less Strapi row decodes to a Measurement', async () => {
    const api = fakeApi()
    // A real Strapi relational row: numeric id + recordId (the domain id), NO `kind` discriminant.
    // The per-kind codec is Measurement.fromJSON, whose parseEntryBase validates kind === 'measurement',
    // so bootstrap must inject it via ROW_KIND_BY_COLLECTION.measurements → strapiRowToShape(row, { kind }).
    // value is a number — Strapi float returns a number, no coercion needed.
    const recordId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const row = {
      id: 7,
      recordId,
      occurredAt: '2026-06-10T16:00:00.000Z',
      metric: 'body.weight_kg',
      value: 82.5,
    }
    api.find = async () => ({ data: [row], meta: {} })
    const { repos } = makeRepositories(fakeStorage() as any, { api, connectivity: manualConnectivity(false) })
    const list = await repos.measurements.list()
    expect(list).toHaveLength(1)
    expect(list[0]).toBeInstanceOf(Measurement)
    expect(list[0].id).toBe(recordId)
    expect(list[0].metric).toBe('body.weight_kg')
    expect(list[0].value).toBe(82.5)
  })

  it('measurements save enqueues to the outbox (no network)', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const { repos } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(false) })
    await repos.measurements.save(new Measurement({ occurredAt: new Date('2026-06-10T16:00:00Z'), metric: 'body.weight_kg', value: 82.5 }))
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({ entity: PATH_BY_COLLECTION.measurements, op: 'save' })
    expect(api.calls).toHaveLength(0)
  })

  it('goals read path decodes a Strapi goal row to a Goal (no kind injection — Goal is not an Entry)', async () => {
    const api = fakeApi()
    // Goal is a standalone personal entity — not Entry-derived. Strapi row has no `kind`
    // discriminant, and Goal.fromJSON does not require one. strapiRowToShape maps
    // recordId → id and strips Strapi-internal keys; no ROW_KIND injection needed.
    const recordId = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
    const row = {
      id: 7,
      recordId,
      name: 'Run weekly',
      metric: 'activity.run.minutes',
      target: 100,
      direction: 'atLeast',
      period: 'week',
      aggregation: 'sum',
      emptyPeriods: 'skip',
      pauses: [{ from: '2026-03-01', to: '2026-03-05' }],
    }
    api.find = async () => ({ data: [row], meta: {} })
    const { repos } = makeRepositories(fakeStorage() as any, { api, connectivity: manualConnectivity(false) })
    const list = await repos.goals.list()
    expect(list).toHaveLength(1)
    expect(list[0]).toBeInstanceOf(Goal)
    expect(list[0].id).toBe(recordId)
    expect(list[0].metric).toBe('activity.run.minutes')
    expect(list[0].target).toBe(100)
    expect(list[0].pauses).toHaveLength(1)
    expect(list[0].pauses[0].from.value).toBe('2026-03-01')
    expect(list[0].pauses[0].to.value).toBe('2026-03-05')
  })

  it('goals save enqueues to the outbox (no network)', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const { repos } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(false) })
    await repos.goals.save(new Goal({ metric: 'activity.run.minutes', target: 100, direction: 'atLeast', period: 'week' }))
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({ entity: PATH_BY_COLLECTION.goals, op: 'save' })
    expect(api.calls).toHaveLength(0)
  })

  it('plans are server-backed: save enqueues, list decodes a Strapi plan row by kind', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const { repos } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(false) })
    const task = new Task({ title: 'Stretch', due: DayKey.of('2026-12-01') })
    await repos.plans.save(task)
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox[0]).toMatchObject({ entity: PATH_BY_COLLECTION.plans, op: 'save' })

    const decoded = decodeBootstrap({ plans: [{ id: 7, documentId: 'd7', recordId: task.id, ...task.toJSON() }] } as any)
    expect(decoded.plans).toHaveLength(1)
    expect(decoded.plans[0]).toBeInstanceOf(Task)
    expect(decoded.plans[0].title).toBe('Stretch')
  })

  it('decodeBootstrap keeps queued catalog writes (a refresh before the drain loses nothing), not personal ones', async () => {
    const storage = fakeStorage()
    const { repos, outbox } = makeRepositories(storage as any, { api: fakeApi(), connectivity: manualConnectivity(false) })
    const mine = new Activity({ name: 'Workout', slug: 'workout' })
    await repos.activities.save(mine)
    const gone = new Activity({ name: 'Old', slug: 'old' })
    await repos.activities.delete(gone.id)
    const row = (a: Activity) => ({ id: 1, documentId: 'd', recordId: a.id, ...a.toJSON() })
    const decoded = decodeBootstrap({ activities: [row(gone)] } as any, outbox)
    expect(decoded.activities.map((a: Activity) => a.id)).toEqual([mine.id])
    expect(decodeBootstrap({ activities: [row(gone)] } as any).activities).toHaveLength(1)
  })

  it('the profile (users) is server-backed at /profiles', async () => {
    const storage = fakeStorage()
    const { repos } = makeRepositories(storage as any, { api: fakeApi(), connectivity: manualConnectivity(false) })
    await repos.users.save(new User({ displayName: 'Me', timezone: 'UTC', defaultCurrency: 'USD', units: 'imperial' }))
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(PATH_BY_COLLECTION.users).toBe('profiles')
    expect(outbox[0]).toMatchObject({ entity: 'profiles', op: 'save', payload: { units: 'imperial' } })
  })

  it('vault collections are server-backed: save enqueues to their REST path, bootstrap rows decode', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const { repos } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(false) })
    const doc = new Document({ name: 'Passport', kind: 'passport' })
    await repos.documents.save(doc)
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    // 'document' is a reserved Strapi model name, so the collection is served at /vault-documents.
    expect(outbox[0]).toMatchObject({ entity: 'vault-documents', op: 'save' })
    expect([PATH_BY_COLLECTION.possessions, PATH_BY_COLLECTION.subscriptions, PATH_BY_COLLECTION.contacts, PATH_BY_COLLECTION.giftIdeas])
      .toEqual(['possessions', 'subscriptions', 'contacts', 'gift-ideas'])

    const decoded = decodeBootstrap({ 'vault-documents': [{ id: 3, documentId: 'd3', recordId: doc.id, name: 'Passport', kind: 'passport', expiresOn: null }] } as any)
    expect(decoded.documents).toHaveLength(1)
    expect(decoded.documents[0]).toBeInstanceOf(Document)
    expect(decoded.documents[0].id).toBe(doc.id)
  })

  it('flush() drains the outbox via api.update (PUT by domain id) when online, then acks', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const { repos, flush } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(true) })
    const note = new Note({ occurredAt: new Date('2026-06-10T16:00:00Z'), text: 'hi' })
    await repos.notes.save(note)
    await flush()
    expect(api.calls).toHaveLength(1)
    // save → PUT /<path>/<domainId> (upsert), NOT POST. The id is the domain id.
    expect(api.calls[0]).toMatchObject({ op: 'update', path: PATH_BY_COLLECTION.notes, id: note.id })
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox).toHaveLength(0) // acked
  })

  it('a same-tab enqueue while online flushes promptly without an explicit flush() call', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const { repos } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(true) })
    const note = new Note({ occurredAt: new Date('2026-06-10T16:00:00Z'), text: 'hi' })
    await repos.notes.save(note) // enqueue → onEnqueue → flush (no external trigger)
    await Promise.resolve() // let the fire-and-forget flush settle
    expect(api.calls).toHaveLength(1)
    expect(api.calls[0]).toMatchObject({ op: 'update', path: PATH_BY_COLLECTION.notes, id: note.id })
    expect(JSON.parse(storage.getItem(OUTBOX_KEY) as string)).toHaveLength(0) // acked
  })

  it('flush() is a no-op when offline (outbox retained)', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    const { repos, flush } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(false) })
    await repos.notes.save(new Note({ occurredAt: new Date('2026-06-10T16:00:00Z'), text: 'hi' }))
    await flush()
    expect(api.calls).toHaveLength(0)
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox).toHaveLength(1)
  })

  it('flush() stops at the first failure, preserving order (failed op retried later)', async () => {
    const storage = fakeStorage()
    const api = fakeApi()
    let fail = true
    api.update = vi.fn(async (path: string, id: string, data: unknown) => {
      if (fail) throw new Error('boom')
      api.calls.push({ op: 'update', path, id, data })
      return data
    })
    const { repos, flush } = makeRepositories(storage as any, { api, connectivity: manualConnectivity(true) })
    await repos.notes.save(new Note({ occurredAt: new Date('2026-06-10T16:00:00Z'), text: 'a' }))
    await flush()
    expect(JSON.parse(storage.getItem(OUTBOX_KEY) as string)).toHaveLength(1) // retained
    fail = false
    await flush()
    expect(JSON.parse(storage.getItem(OUTBOX_KEY) as string)).toHaveLength(0) // drained
  })

  it('mints outbox mutation ids from the injected newId', async () => {
    const storage = fakeStorage()
    const { repos } = makeRepositories(storage as any, { api: fakeApi(), connectivity: manualConnectivity(false), newId: () => 'mutation-1' })
    await repos.notes.save(new Note({ occurredAt: new Date('2026-06-10T16:00:00Z'), text: 'hi' }))
    const outbox = JSON.parse(storage.getItem(OUTBOX_KEY) as string)
    expect(outbox[0].id).toBe('mutation-1')
  })

  it('fallbackId has the m-<time>-<rand> shape', () => {
    expect(fallbackId()).toMatch(/^m-\d+-[a-z0-9]+$/)
  })
})

describe('createFlusher', () => {
  it('routes delete mutations to api.remove with the payload id', async () => {
    const api = fakeApi()
    const outbox: any = {
      _q: [{ id: 'm1', entity: 'notes', op: 'delete', payload: { id: 'rec-1' }, baseUpdatedAt: null, enqueuedAt: '' }],
      peekAll() { return this._q.slice() },
      ack(id: string) { this._q = this._q.filter((m: any) => m.id !== id) },
      enqueue() { throw new Error('unused') },
      size() { return this._q.length },
    }
    const flush = createFlusher(outbox, api, manualConnectivity(true))
    await flush()
    expect(api.calls).toEqual([{ op: 'remove', path: 'notes', id: 'rec-1' }])
    expect(outbox.size()).toBe(0)
  })

  it('an op enqueued mid-drain is flushed by the same drain (no stranded writes)', async () => {
    // Regression: a quick save-then-delete enqueues the delete while the save's drain is
    // in flight; the re-entrant flush() call must schedule another pass, not drop it.
    let releaseFirstPut: (v?: unknown) => void = () => {}
    const gate = new Promise((r) => { releaseFirstPut = r })
    const calls: any[] = []
    const api: any = {
      update: async (path: string, id: string) => {
        calls.push({ op: 'update', path, id })
        if (calls.length === 1) await gate
      },
      remove: async (path: string, id: string) => { calls.push({ op: 'remove', path, id }) },
    }
    const outbox: any = {
      _q: [{ id: 'm1', entity: 'notes', op: 'save', payload: { id: 'rec-1' }, baseUpdatedAt: null, enqueuedAt: '' }],
      peekAll() { return this._q.slice() },
      ack(id: string) { this._q = this._q.filter((m: any) => m.id !== id) },
      enqueue() { throw new Error('unused') },
      size() { return this._q.length },
    }
    const flush = createFlusher(outbox, api, manualConnectivity(true))
    const firstDrain = flush() // drains m1, parked on the gate
    outbox._q.push({ id: 'm2', entity: 'notes', op: 'delete', payload: { id: 'rec-1' }, baseUpdatedAt: null, enqueuedAt: '' })
    void flush() // what onEnqueue does mid-drain
    releaseFirstPut()
    await firstDrain
    expect(calls).toEqual([
      { op: 'update', path: 'notes', id: 'rec-1' },
      { op: 'remove', path: 'notes', id: 'rec-1' },
    ])
    expect(outbox.size()).toBe(0)
  })

  describe('across tabs (one shared outbox, one flusher per tab)', () => {
    /** A serializing in-process mutex — what navigator.locks does per origin across tabs. */
    function memLock() {
      let chain: Promise<unknown> = Promise.resolve()
      const names: string[] = []
      return {
        names,
        runExclusive: (name: string, fn: () => Promise<void>) => {
          names.push(name)
          const p = chain.then(() => fn())
          chain = p.catch(() => {})
          return p
        },
      }
    }
    /** Two "tabs": same localStorage-backed outbox, same slow server, a flusher each. */
    function twoTabs(lock?: ReturnType<typeof memLock>) {
      const storage = fakeStorage()
      const puts: string[] = []
      const api: any = { update: async (_path: string, id: string) => { puts.push(id); await new Promise((r) => setTimeout(r, 5)) } }
      let n = 0
      const outboxOf = () => createWriteOutbox(storage, OUTBOX_KEY, () => new Date(0), () => `m${++n}`)
      const a = outboxOf()
      a.enqueue({ entity: 'plans', op: 'save', payload: { id: 'rec-1' }, baseUpdatedAt: null })
      a.enqueue({ entity: 'plans', op: 'save', payload: { id: 'rec-2' }, baseUpdatedAt: null })
      const flushA = createFlusher(a, api, manualConnectivity(true), lock)
      const flushB = createFlusher(outboxOf(), api, manualConnectivity(true), lock)
      return { puts, flushA, flushB, outbox: a }
    }

    it('without a lock, two tabs draining at once send every write twice (the race)', async () => {
      const { puts, flushA, flushB } = twoTabs()
      await Promise.all([flushA(), flushB()])
      expect(puts).toEqual(['rec-1', 'rec-1', 'rec-2', 'rec-2'])
    })

    it('with the cross-tab lock, each queued write reaches the server exactly once', async () => {
      const lock = memLock()
      const { puts, flushA, flushB, outbox } = twoTabs(lock)
      await Promise.all([flushA(), flushB()])
      expect(puts).toEqual(['rec-1', 'rec-2'])
      expect(outbox.size()).toBe(0)
      expect(lock.names).toContain('oyl-flush')
    })

    it('offline: the lock is never requested', async () => {
      const lock = memLock()
      const storage = fakeStorage()
      const outbox = createWriteOutbox(storage, OUTBOX_KEY, () => new Date(0), () => 'm1')
      outbox.enqueue({ entity: 'plans', op: 'save', payload: { id: 'rec-1' }, baseUpdatedAt: null })
      await createFlusher(outbox, fakeApi(), manualConnectivity(false), lock)()
      expect(lock.names).toEqual([])
      expect(outbox.size()).toBe(1)
    })
  })
})
