import { describe, expect, it } from 'vitest'
import { AUTH_KEY, API_BASE_URL_KEY, OUTBOX_KEY, OUTBOX_OWNER_KEY, PROFILE_KEY, STORAGE_MODE_KEY } from '@oyl/all-of-oyl/client'
import { accountIsEmpty, createApp, deployedBuild } from './compose.js'
import type { BootWindow } from './types.js'

/** A Storage over a Map (happy-dom is not loaded in the unit project). */
function memoryStorage(seed: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(seed))
  return {
    get length() { return map.size },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
  }
}

const ORIGIN = 'http://localhost:8043'
const API = 'http://localhost:1341/api'

/** A BootWindow over an in-memory history stack and a scripted fetch. */
function fakeWindow(initialPath: string, opts: { storage?: Storage; fetch?: typeof fetch } = {}) {
  let current = new URL(initialPath, ORIGIN)
  const entries: string[] = [current.pathname + current.search]
  const listeners = new Map<string, Set<(e: unknown) => void>>()
  const calls: string[] = []
  const win = {
    location: {
      get pathname() { return current.pathname }, get search() { return current.search }, get hash() { return current.hash },
      origin: ORIGIN, hostname: 'localhost',
      reload: () => calls.push('reload'), assign: (u: string) => calls.push(`assign:${u}`),
    },
    history: {
      scrollRestoration: 'auto',
      pushState: (_d: unknown, _u: string, url: string) => { current = new URL(url, current); entries.push(current.pathname + current.search); calls.push(`push:${url}`) },
      replaceState: (_d: unknown, _u: string, url: string) => { current = new URL(url, current); entries[entries.length - 1] = current.pathname + current.search; calls.push(`replace:${url}`) },
    },
    URL,
    navigator: { onLine: true },
    document: { title: '', querySelector: () => null, documentElement: { dataset: {}, style: { colorScheme: '' } }, addEventListener() {}, removeEventListener() {} },
    localStorage: opts.storage ?? memoryStorage(),
    sessionStorage: memoryStorage(),
    fetch: opts.fetch ?? (async () => new Response('{}', { status: 404 })),
    addEventListener: (t: string, fn: (e: unknown) => void) => { (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(fn) },
    removeEventListener: (t: string, fn: (e: unknown) => void) => { listeners.get(t)?.delete(fn) },
  }
  return { win: win as unknown as BootWindow, entries, calls, listeners }
}

const remoteSignedOut = () => memoryStorage({ [STORAGE_MODE_KEY]: 'remote', [API_BASE_URL_KEY]: API })
const remoteSignedIn = () =>
  memoryStorage({ [STORAGE_MODE_KEY]: 'remote', [API_BASE_URL_KEY]: API, [AUTH_KEY]: JSON.stringify({ token: 't', user: { id: 1, username: 'u', email: 'u@x' } }) })

/** A fetch that answers the boot's requests: /access, /bootstrap (empty), /profiles (profile list), /google/config. */
function apiFetch(log: string[], bootstrap: Record<string, unknown[]> = {}, { admin = true, profiles = [] as unknown[] } = {}): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input)
    log.push(url.replace(API, ''))
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (url.endsWith('/access')) return json({ admin })
    if (url.endsWith('/bootstrap')) return json({ data: bootstrap })
    if (url.includes('/profiles')) return json({ data: profiles, meta: {} })
    if (url.includes('/google/config')) return json({ data: { configured: false } })
    return json({ data: [], meta: {} })
  }) as typeof fetch
}

describe('createApp boot order', () => {
  it('remote mode with no session: redirects to /login with replaceState before any API call', async () => {
    const log: string[] = []
    const { win, calls } = fakeWindow('/journal', { storage: remoteSignedOut(), fetch: apiFetch(log) })
    const app = await createApp(win)
    expect(app.routeState.route.get()).toBe('login')
    expect(calls).toContain('replace:/login')
    expect(calls.some((c) => c.startsWith('push:'))).toBe(false)
    expect(log.filter((u) => u.includes('bootstrap'))).toEqual([])
  })

  it('signed out: the server-backed profile is not read (no unauthenticated /profiles call)', async () => {
    const log: string[] = []
    const { win } = fakeWindow('/journal', { storage: remoteSignedOut(), fetch: apiFetch(log) })
    await createApp(win)
    expect(log.filter((u) => u.includes('/profiles'))).toEqual([])
  })

  it('signed in: the profile snapshot drives the boot tz, and the profile rides /bootstrap (no /profiles call)', async () => {
    const log: string[] = []
    const user = { id: '0b8a6c55-6d5f-4b0e-9a3e-3f1f5a3c2a11', displayName: 'Me', timezone: 'Pacific/Auckland', defaultCurrency: 'NZD', units: 'imperial' }
    const row = { id: 3, documentId: 'd3', recordId: user.id, displayName: 'Me', timezone: 'Pacific/Auckland', defaultCurrency: 'NZD', units: 'imperial' }
    const storage = remoteSignedIn()
    storage.setItem(PROFILE_KEY, JSON.stringify(user))
    const { win, calls } = fakeWindow('/journal', { storage, fetch: apiFetch(log, { profiles: [row] }) })
    const app = await createApp(win)
    expect(app.tz).toBe('Pacific/Auckland')
    expect(app.profileStore.profile.get()?.units).toBe('imperial')
    expect(log.filter((u) => u.includes('/profiles'))).toEqual([])
    expect(calls).not.toContain('reload')
  })

  it('signed in on a new device: adopts the bootstrap profile and reloads once to rebuild with its tz/units', async () => {
    const log: string[] = []
    const row = { id: 3, documentId: 'd3', recordId: '0b8a6c55-6d5f-4b0e-9a3e-3f1f5a3c2a11', displayName: 'Me', timezone: 'Pacific/Auckland', defaultCurrency: 'NZD', units: 'imperial' }
    const storage = remoteSignedIn()
    const { win, calls } = fakeWindow('/journal', { storage, fetch: apiFetch(log, { profiles: [row] }) })
    const app = await createApp(win)
    expect(app.profileStore.profile.get()?.timezone).toBe('Pacific/Auckland')
    expect(calls.filter((c) => c === 'reload')).toHaveLength(1)
    expect(JSON.parse(storage.getItem(PROFILE_KEY)!).units).toBe('imperial')
  })

  it('a profile save still queued is not reverted by the boot read of the server copy', async () => {
    const user = { id: '0b8a6c55-6d5f-4b0e-9a3e-3f1f5a3c2a11', displayName: 'Me', timezone: 'UTC', defaultCurrency: 'USD', units: 'imperial' }
    const row = { id: 3, documentId: 'd3', recordId: user.id, displayName: 'Me', timezone: 'UTC', defaultCurrency: 'USD', units: 'metric' }
    const storage = remoteSignedIn()
    storage.setItem(PROFILE_KEY, JSON.stringify(user))
    storage.setItem(OUTBOX_OWNER_KEY, '1')
    storage.setItem(OUTBOX_KEY, JSON.stringify([{ id: 'q1', entity: 'profiles', op: 'save', payload: user, baseUpdatedAt: null, enqueuedAt: '2026-12-01T00:00:00.000Z' }]))
    const offline = apiFetch([], { profiles: [row] })
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'PUT' ? new Response('{}', { status: 503 }) : offline(input, init)) as typeof fetch
    const { win } = fakeWindow('/journal', { storage, fetch: fetchFn })
    const app = await createApp(win)
    expect(app.profileStore.profile.get()?.units).toBe('imperial')
  })

  it('writes queued under another account are dropped at sign-in, not flushed into this one', async () => {
    const log: string[] = []
    const storage = remoteSignedIn() // user id 1
    storage.setItem(OUTBOX_OWNER_KEY, '99')
    storage.setItem(PROFILE_KEY, JSON.stringify({ id: '0b8a6c55-6d5f-4b0e-9a3e-3f1f5a3c2a11', displayName: 'Someone else', timezone: 'Asia/Tokyo', defaultCurrency: 'USD', weightKg: 70 }))
    storage.setItem(OUTBOX_KEY, JSON.stringify([{ id: 'q1', entity: 'profiles', op: 'save', payload: { id: 'x' }, baseUpdatedAt: null, enqueuedAt: '2026-12-01T00:00:00.000Z' }]))
    const { win } = fakeWindow('/journal', { storage, fetch: apiFetch(log) })
    const app = await createApp(win)
    expect(app.tz).not.toBe('Asia/Tokyo') // boot never built from the other account's snapshot
    expect(JSON.parse(storage.getItem(OUTBOX_KEY) ?? '[]')).toEqual([])
    expect(storage.getItem(OUTBOX_OWNER_KEY)).toBe('1')
    expect(storage.getItem(PROFILE_KEY) || null).toBeNull() // the other account's snapshot is gone too
    expect(log.some((u) => u.startsWith('/profiles/x'))).toBe(false)
  })

  it('drains the outbox under the cross-tab Web Lock, so two open tabs never send the same write twice', async () => {
    const log: string[] = []
    const storage = remoteSignedIn()
    storage.setItem(OUTBOX_OWNER_KEY, '1')
    storage.setItem(OUTBOX_KEY, JSON.stringify([{ id: 'q1', entity: 'plans', op: 'save', payload: { id: 'rec-1' }, baseUpdatedAt: null, enqueuedAt: '2026-12-01T00:00:00.000Z' }]))
    const locked: string[] = []
    const { win } = fakeWindow('/planner', { storage, fetch: apiFetch(log) })
    ;(win.navigator as { locks?: unknown }).locks = { request: (name: string, fn: () => Promise<void>) => { locked.push(name); return fn() } }
    await createApp(win)
    await expect.poll(() => JSON.parse(storage.getItem(OUTBOX_KEY) ?? '[]')).toEqual([])
    expect(locked).toContain('oyl-flush')
    expect(log.filter((u) => u.startsWith('/plans/rec-1'))).toHaveLength(1)
  })

  it('a /bootstrap without a profiles key (older backend) keeps the snapshot and reads /profiles instead', async () => {
    const log: string[] = []
    const user = { id: '0b8a6c55-6d5f-4b0e-9a3e-3f1f5a3c2a11', displayName: 'Me', timezone: 'Pacific/Auckland', defaultCurrency: 'NZD', units: 'imperial' }
    const row = { id: 3, documentId: 'd3', recordId: user.id, displayName: 'Me', timezone: 'Pacific/Auckland', defaultCurrency: 'NZD', units: 'imperial' }
    const storage = remoteSignedIn()
    storage.setItem(PROFILE_KEY, JSON.stringify(user))
    const { win, calls } = fakeWindow('/journal', { storage, fetch: apiFetch(log, { notes: [] }, { profiles: [row] }) })
    const app = await createApp(win)
    expect(app.profileStore.profile.get()?.units).toBe('imperial')
    expect(log.filter((u) => u.includes('/profiles'))).toHaveLength(1)
    expect(calls).not.toContain('reload')
  })

  it('a saved profile alone does not make the account non-empty (?seed still works)', () => {
    const counts = { get: () => ({ users: 1 }) }
    expect(accountIsEmpty({ counts })).toBe(true)
    expect(accountIsEmpty({ counts: { get: () => ({ users: 1, notes: 1 }) } })).toBe(false)
  })

  it('with a session: boots from one /bootstrap and lands on the requested route', async () => {
    const log: string[] = []
    const { win } = fakeWindow('/status', { storage: remoteSignedIn(), fetch: apiFetch(log) })
    const app = await createApp(win)
    expect(app.routeState.route.get()).toBe('status')
    expect(log.filter((u) => u.endsWith('/bootstrap'))).toHaveLength(1)
    expect(app.dataState.counts.get()).toBeTypeOf('object')
    expect(app.mode).toBe('remote')
    expect(app.apiBase).toBe(API)
  })

  it("'/' redirects to '/status' (keeping the query)", async () => {
    const log: string[] = []
    const { win, calls } = fakeWindow('/?x=1', { storage: remoteSignedIn(), fetch: apiFetch(log) })
    const app = await createApp(win)
    expect(app.routeState.route.get()).toBe('status')
    expect(calls).toContain('replace:/status?x=1')
  })

  it('asks GET /access before the boot read and exposes the answer', async () => {
    const log: string[] = []
    const { win } = fakeWindow('/journal', { storage: remoteSignedIn(), fetch: apiFetch(log) })
    const app = await createApp(win)
    expect(log.indexOf('/access')).toBeGreaterThanOrEqual(0)
    expect(log.indexOf('/access')).toBeLessThan(log.indexOf('/bootstrap'))
    expect(app.accessState.admin.get()).toBe(true)
  })

  it('a non-admin reaching /status (deep link or the / default) lands on /journal instead', async () => {
    for (const path of ['/status', '/']) {
      const { win, calls } = fakeWindow(path, { storage: remoteSignedIn(), fetch: apiFetch([], {}, { admin: false }) })
      const app = await createApp(win)
      await new Promise((r) => setTimeout(r, 0))
      expect(app.accessState.admin.get()).toBe(false)
      expect(app.routeState.route.get(), path).toBe('journal')
      expect(calls.at(-1), path).toBe('replace:/journal')
    }
  })

  it('a non-admin navigating to /status later is sent back to /journal', async () => {
    const { win } = fakeWindow('/planner', { storage: remoteSignedIn(), fetch: apiFetch([], {}, { admin: false }) })
    const app = await createApp(win)
    app.routeState.navigate('/status')
    await new Promise((r) => setTimeout(r, 0)) // effects re-run on a microtask, the redirect on the next
    expect(app.routeState.route.get()).toBe('journal')
  })

  it('logging out forgets the admin flag', async () => {
    const { win } = fakeWindow('/status', { storage: remoteSignedIn(), fetch: apiFetch([]) })
    const app = await createApp(win)
    expect(app.accessState.admin.get()).toBe(true)
    app.authState.logout()
    await new Promise((r) => setTimeout(r, 0))
    expect(app.accessState.admin.get()).toBe(false)
  })

  it('probes the food database at boot and exposes the store', async () => {
    const log: string[] = []
    const { win } = fakeWindow('/nutrition', { storage: remoteSignedIn(), fetch: apiFetch(log) })
    const app = await createApp(win)
    await new Promise((r) => setTimeout(r, 0))
    expect(log).toContain('/food-db/status')
    expect(app.foodSearch.availability.get()).toEqual({ available: false })
  })

  it('a dead backend surfaces the reach-failure notice instead of throwing', async () => {
    const failing = (async () => { throw new TypeError('Failed to fetch') }) as unknown as typeof fetch
    const { win } = fakeWindow('/status', { storage: remoteSignedIn(), fetch: failing })
    const app = await createApp(win)
    expect(app.noticeState.notice.get()).toMatch(/Couldn't reach the backend/)
  })

  it('adopts a #google= session before the guard runs and lands on /status', async () => {
    const log: string[] = []
    const base = apiFetch(log)
    const withMe = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/users/me')) return new Response(JSON.stringify({ id: 7, username: 'g', email: 'g@x' }), { status: 200 })
      return base(input, init)
    }) as typeof fetch
    const { win, calls } = fakeWindow('/login#google=JWT', { storage: remoteSignedOut(), fetch: withMe })
    const app = await createApp(win)
    expect(app.authState.session.get()?.user.username).toBe('g')
    expect(app.routeState.route.get()).toBe('status')
    // The last history write is the post-adoption redirect, not the guard's /login.
    expect(calls.filter((c) => c.startsWith('replace:')).at(-1)).toBe('replace:/status')
    // Hash removed from history (never survives into a shared link).
    expect(win.location.hash).toBe('')
  })

  it('exposes the connection settings and onAuthenticated wiring', async () => {
    const log: string[] = []
    const { win, calls } = fakeWindow('/status', { storage: remoteSignedIn(), fetch: apiFetch(log) })
    const app = await createApp(win)
    expect(app.connection).toMatchObject({ mode: 'remote', apiBaseUrl: API })
    app.connection.onApply('remote', 'http://x/api')
    expect(app.storage.getItem(API_BASE_URL_KEY)).toBe('http://x/api')
    expect(calls).toContain('reload')
    app.onAuthenticated()
    expect(calls).toContain('assign:/status')
  })
})

describe('deployedBuild', () => {
  const doc = (content: string | null) => ({ querySelector: () => (content === null ? null : { content }) }) as unknown as Pick<Document, 'querySelector'>
  it('reads the deploy-injected commit, and is undefined when the seam is empty or missing', () => {
    expect(deployedBuild(doc('a1b2c3d'))).toBe('a1b2c3d')
    expect(deployedBuild(doc(''))).toBeUndefined()
    expect(deployedBuild(doc(null))).toBeUndefined()
  })
})
