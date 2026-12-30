import { createApiClient, DayKey, entitiesByKind } from '@oyl/all-of-oyl'
import {
  signal, effect,
  createRouteState, createDataState, createAuthState, createAccessState, googleErrorMessage, createGoogleStore, createFoodSearchStore,
  createNoticeState, createBrowserConnectivity, createBrowserLock, makeRepositories, createProfileStore, resolveTimezone,
  shouldRedirectToLogin, tzNeedsReload, seedAccount,
  isOylKey, SETTINGS_KEY, AUTH_KEY, TZ_RELOADED_KEY, OUTBOX_KEY, PATH_BY_COLLECTION, claimOutbox,
  getApiBaseUrl, getStorageMode, setApiBaseUrl, setStorageMode, defaultApiBaseUrl,
  defaultTimezone, now,
} from '@oyl/all-of-oyl/client'
import { createThemeApplier, createThemeState } from './theme.js'
import { interceptLinks } from './link-interceptor.js'
import { titleFor } from './titles.js'
import { adminRedirect } from './admin-routes.js'
import { browserDataPorts, type GlobalLike } from './ports.js'
import type { App, BootDeps, BootWindow } from './types.js'

/**
 * The composition root: a port of vanilla-oyl's main.js `boot()` minus DOM construction.
 * Builds every state object in the proven order and returns them for <oyl-app> to wire
 * into components. Pure wiring — `win`/`doc`/`deps` are injectable so the boot order and
 * its decisions are unit-testable against fakes.
 *
 * Online-first, account-required: always build ONE api client + outbox + cache + repos and
 * start the flusher. The server is the source of truth; writes enqueue to the outbox and
 * flush when online (on the `online` event and after each enqueue).
 */
export async function createApp(win: BootWindow, deps: BootDeps = {}): Promise<App> {
  const storage = deps.storage ?? win.localStorage
  const session = deps.sessionStorage ?? win.sessionStorage
  const fetch = deps.fetch ?? win.fetch.bind(win)
  const doc = win.document

  const themeState = createThemeState(storage)
  const routeState = createRouteState(win, { interceptLinks: (navigate) => interceptLinks(win as unknown as Window, navigate) })
  const host = win.location.hostname
  // Deploy-injected API base (see index.html <meta name="oyl-api-base">); '' means hostname rules.
  const metaBase = (doc.querySelector('meta[name="oyl-api-base"]') as { content?: string } | null)?.content ?? ''
  const apiBase = getApiBaseUrl(storage, host, metaBase)
  const apiDefault = defaultApiBaseUrl(host, metaBase)
  const authState = createAuthState(storage, { baseUrl: apiBase, fetch })
  const accessState = createAccessState(storage, {
    baseUrl: apiBase, fetch, getToken: authState.getToken, userId: () => authState.session.get()?.user.id ?? null,
  })
  const noticeState = createNoticeState()
  const mode = getStorageMode(storage, host)

  const googleStore = createGoogleStore({ baseUrl: apiBase, fetch, getToken: authState.getToken })
  const googleLoginHref = signal<{ href: string } | null>(null)
  // OAuth return: adopt #google=<jwt> / surface #google_error=<code> BEFORE the login guard
  // runs below, so a fragment-delivered session wins over the "no session → /login" redirect.
  const adoption = await authState.adoptTokenFromHash(win)
  if (adoption.adopted) setStorageMode(storage, 'remote')
  if (adoption.error) noticeState.show(googleErrorMessage(adoption.error))

  const api = createApiClient({ baseUrl: apiBase, fetch, getToken: authState.getToken, onAuthError: () => authState.logout() })
  const foodSearch = createFoodSearchStore({ api, baseUrl: apiBase, fetch })
  const connectivity = createBrowserConnectivity(win)
  const ports = browserDataPorts(deps.globals ?? (win as unknown as GlobalLike))
  // Every tab shares the outbox; the Web Lock makes one tab at a time drain it (see createFlusher).
  const lock = createBrowserLock(win)
  const { repos, outbox, flush } = makeRepositories(storage, { api, connectivity, newId: ports.newId, lock })
  // The outbox is per browser: writes another account queued must never flush into this one.
  const profileStore = createProfileStore(repos, storage)
  // A different account taking over also drops the last one's profile snapshot (before restore()).
  const claim = () => { const user = authState.session.get()?.user; if (user) claimOutbox(outbox, storage, user.id, () => profileStore.clear()) }
  claim()
  // A profile save still in the outbox is newer than the server copy: keep the local one
  // (adopting would revert the form, and the next save would build on the reverted copy).
  const profileSavePending = () => outbox.peekAll().some((m) => m.entity === PATH_BY_COLLECTION.users)
  // The profile is server-backed (/profiles) and rides the one /bootstrap request. Boot builds
  // with the last snapshot (no request); the bootstrap copy is adopted below, and a device
  // whose snapshot was stale or missing reloads once (see the tz/units check after refresh).
  if (authState.session.get()) profileStore.restore()
  const browserTz = defaultTimezone()
  const tz = resolveTimezone(profileStore.profile.get(), browserTz)
  const bootUnits = profileStore.profile.get()?.units ?? 'metric'
  let profileAdopted = false
  // refresh() boots from ONE GET /bootstrap (all collections in a single round trip);
  // it falls back to per-collection reads if the backend lacks the endpoint.
  const dataState = createDataState(storage, themeState, {
    repos, outbox, timezone: tz, bootstrap: () => api.bootstrap(),
    // An older backend's payload has no `profiles` key: that is "unknown", not "no profile" —
    // leave the snapshot alone and read /profiles on its own below.
    onBootstrap: (lists, payload) => {
      if (!(PATH_BY_COLLECTION.users in payload)) return
      if (!profileSavePending()) profileStore.adopt(lists.users)
      profileAdopted = true
    }, estimateStorage: ports.estimateStorage, build: deployedBuild(doc) ?? ports.build,
  })

  // Theme applied reactively (the inline head script already set the first paint).
  const applyThemeSettings = createThemeApplier(doc)
  effect(() => applyThemeSettings(themeState.settings.get()))
  routeState.start()
  effect(() => { doc.title = titleFor(routeState.route.get()) })

  // Hash-adopted sign-ins never go through the login form, so onAuthenticated never fires —
  // send the user off /login (or /, already redirected to /status by start() above) into the app.
  if (adoption.adopted && (win.location.pathname === '/login' || win.location.pathname === '/')) {
    routeState.navigate('/status', { replace: true })
  }

  // Force the login page in Remote mode with no session (before touching the network).
  if (shouldRedirectToLogin(mode, authState.session.get(), routeState.route.get())) {
    routeState.navigate('/login', { replace: true })
  }

  const refreshTick = signal(0)
  const bump = () => refreshTick.set(refreshTick.get() + 1)
  const flushAndRefresh = () => void flush().then(() => { dataState.refreshPending(); bump() }).catch(() => {})
  /**
   * Drain, then re-pull. `flush()` returns at once when a drain is already running (it only
   * flags a re-pass — see createFlusher), so completion is observed through the outbox size:
   * wait until it is empty, giving up after `stallMs` without progress or `maxMs` overall (a
   * stuck op waits for its retry trigger; a dead backend must not hang the caller).
   * Resolves true when every queued write reached the server.
   */
  const flushThenRefresh = async ({ stallMs = 5000, maxMs = 90_000 } = {}) => {
    await flush().catch(() => {})
    const started = Date.now()
    let last = outbox.size()
    let lastChange = started
    while (outbox.size() > 0 && Date.now() - lastChange < stallMs && Date.now() - started < maxMs) {
      await new Promise((r) => setTimeout(r, 50))
      const size = outbox.size()
      if (size !== last) { last = size; lastChange = Date.now() }
    }
    const drained = outbox.size() === 0
    dataState.refreshPending()
    await dataState.refresh().catch(() => {})
    bump()
    return drained
  }

  const hasSession = !!authState.session.get()
  if (hasSession) {
    // Before the admin guard below reads it: who may see the Status screen.
    await accessState.load()
    try {
      await dataState.refresh()
      bump()
      // Older backend without /bootstrap: read the profile on its own.
      if (!profileAdopted && !profileSavePending()) await profileStore.load()
      // New-device correction: if the server profile's tz or units differ from what this boot
      // was built with (a stale or missing snapshot), reload once.
      const pulled = profileStore.profile.get()
      const stale = tzNeedsReload(tz, pulled, browserTz) || (pulled?.units ?? 'metric') !== bootUnits
      if (stale && !session.getItem(TZ_RELOADED_KEY)) {
        session.setItem(TZ_RELOADED_KEY, '1')
        win.location.reload()
      }
    } catch {
      noticeState.show("Couldn't reach the backend — sign in at /login or reload to retry.")
    }
    // Drain any writes queued offline / from a prior session.
    flushAndRefresh()
  }

  // Google affordances: pre-auth config probe feeds the login button; signed-in status feeds
  // Profile. Fire-and-forget — the app renders immediately regardless of network latency.
  // Sequenced (not concurrent): probe() and loadStatus() both write `connection`, and probe()
  // has no "don't downgrade" guard the way loadStatus() does — chaining loadStatus() after
  // probe() guarantees the more authoritative, signed-in-only read is always the last write.
  void googleStore.probe().then(() => {
    const state = googleStore.connection.get().state
    const unconfigured = state === 'unconfigured' || state === 'unknown'
    googleLoginHref.set(unconfigured ? null : { href: `${apiBase}/google/connect?mode=login` })
    // Only hit /google/status when probe() found Google configured — an unconfigured backend
    // 501s that route and the browser logs a console.error for any non-2xx fetch (e2e hygiene).
    // Re-check the session NOW: a logout during the probe would turn this into a 401.
    if (!!authState.session.get() && !unconfigured) return googleStore.loadStatus()
  })

  // Food database: a public probe (pre-auth is fine); search stays hidden until it answers available.
  void foodSearch.probe()

  // Flush the outbox whenever connectivity returns online, then refresh the pending indicator.
  connectivity.subscribe((online) => { if (online) flushAndRefresh() })

  let wasSignedIn = !!authState.session.get()
  effect(() => {
    const signedIn = !!authState.session.get()
    if (signedIn && !wasSignedIn) { claim(); flushAndRefresh() }
    if (!signedIn && wasSignedIn) { accessState.clear(); profileStore.clear() }
    wasSignedIn = signedIn
    if (shouldRedirectToLogin(mode, authState.session.get(), routeState.route.get())) {
      // Deferred: this effect deliberately tracks the route (it guards every navigation),
      // so a synchronous navigate() here would write a signal the effect reads (a cycle).
      queueMicrotask(() => {
        if (shouldRedirectToLogin(mode, authState.session.get(), routeState.route.get())) {
          routeState.navigate('/login', { replace: true })
        }
      })
    }
  })

  // Admin-only screens (Status): a signed-in non-admin reaching one — a deep link, the `/`
  // default, the post-login landing — is sent to the Journal instead. Same deferral as above.
  effect(() => {
    const leaveTo = () => adminRedirect(routeState.route.get(), { signedIn: !!authState.session.get(), admin: accessState.admin.get() })
    if (leaveTo()) {
      queueMicrotask(() => {
        const target = leaveTo()
        if (target) routeState.navigate(target, { replace: true })
      })
    }
  })

  // Multi-tab coherence: react to writes from other tabs. An outbox write in another tab
  // also triggers a flush here (the originating tab flushes on its own online/sign-in path).
  const debouncedRefresh = debounce(() => void dataState.refresh().then(bump), 150)
  win.addEventListener('storage', (e: StorageEvent) => {
    if (!e.key || !isOylKey(e.key)) return
    if (e.key === SETTINGS_KEY) themeState.refresh()
    else if (e.key === AUTH_KEY) authState.refresh()
    else if (e.key === OUTBOX_KEY) flushAndRefresh()
    else debouncedRefresh()
  })

  win.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
    const r = e.reason as { name?: string; code?: string } | null
    if (r && (r.name === 'HttpRepositoryError' || r.code === 'REVISION_CONFLICT')) {
      noticeState.show('A change could not be saved to the server — it will retry.')
      e.preventDefault()
    }
  })

  // ?seed convenience for dev/demo: populate an EMPTY signed-in account through the
  // stores (writes flush to the server). Non-empty accounts are left alone — reloads
  // with the query present must not duplicate data.
  if (new URLSearchParams(win.location.search).has('seed') && hasSession && accountIsEmpty(dataState)) {
    await seedAccount(dataState, DayKey.from(now(), tz))
  }

  return {
    win, storage, mode, apiBase, apiDefault, tz,
    routeState, authState, accessState, noticeState, themeState, dataState, profileStore, googleStore, foodSearch, googleLoginHref, refreshTick,
    flush: flushAndRefresh,
    flushAndRefresh: flushThenRefresh,
    connection: {
      mode, apiBaseUrl: apiBase, defaultApiBaseUrl: apiDefault,
      onApply: (m, url) => { setStorageMode(storage, m); setApiBaseUrl(storage, url); win.location.reload() },
    },
    onAuthenticated: () => { setStorageMode(storage, 'remote'); win.location.assign('/status') },
  }
}

/**
 * Whether the account holds no records yet — from the boot-refresh counts snapshot.
 * Only PERSONAL (owner-scoped) collections count: the shared catalog (public-or-mine)
 * can be non-empty for a brand-new account and says nothing about ITS data.
 */
export function accountIsEmpty(dataState: { counts: { get(): Record<string, number> } }): boolean {
  const counts = dataState.counts.get()
  // The profile (users) is settings, not data: saving it first must not block ?seed.
  return entitiesByKind('personal').every((name) => name === 'users' || (counts[name] ?? 0) === 0)
}

function debounce(fn: () => void, ms: number): () => void {
  let t: ReturnType<typeof setTimeout> | undefined
  return () => { clearTimeout(t); t = setTimeout(fn, ms) }
}

/** The deploy-injected commit (index.html <meta name="oyl-build">, filled by publish-www.sh); undefined when unset. */
export function deployedBuild(doc: Pick<Document, 'querySelector'>): string | undefined {
  const content = (doc.querySelector('meta[name="oyl-build"]') as { content?: string } | null)?.content ?? ''
  return content.trim() || undefined
}
