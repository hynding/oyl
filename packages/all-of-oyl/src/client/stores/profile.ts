import { signal } from '../reactive/signal.js'
import { User } from '../../index.js'
import type { Repository } from '../../index.js'
import type { StorageLike } from '../ports.js'
import { PROFILE_ID_KEY, PROFILE_KEY } from '../storage/keys.js'

export type ProfilePatch = Partial<{ displayName: string, timezone: string, defaultCurrency: string, units: 'metric'|'imperial', birthday: string, weightKg: number, heightCm: number, gender: string, location: string }>

/** Effective timezone: the stored profile's, else the browser's. */
export function resolveTimezone(profile: User | null, browserTz: string): string {
  return profile?.timezone ?? browserTz
}

/**
 * The current-user profile over repos.users. Single-user: the pinned id (oyl/profile-id),
 * else the first record (the server keeps one per owner). save() is create-or-update + re-pin.
 * Every load/adopt/save also snapshots the profile (oyl/profile) so the next boot can
 * restore() tz/units synchronously and take the fresh copy from /bootstrap via adopt().
 */
export function createProfileStore(repos: { users: Repository<User> }, storage: Pick<StorageLike, 'getItem' | 'setItem'>) {
  const profile = signal(null as User | null)

  function remember(u: User) {
    storage.setItem(PROFILE_ID_KEY, u.id)
    storage.setItem(PROFILE_KEY, JSON.stringify(u.toJSON()))
    profile.set(u)
  }

  /** Pick the current profile out of a full list (a read, or the bootstrap payload). */
  function adopt(all: User[]) {
    if (all.length === 0) { clear(); return }
    const pinned = storage.getItem(PROFILE_ID_KEY)
    remember(((pinned && all.find((u) => u.id === pinned)) || all[0]) as User)
  }

  async function load() {
    adopt(await repos.users.list())
  }

  /** The last snapshot, without a request (boot); null when none or unreadable. */
  function restore() {
    const raw = storage.getItem(PROFILE_KEY)
    if (!raw) { profile.set(null); return }
    try { profile.set(User.fromJSON(JSON.parse(raw))) } catch { profile.set(null) }
  }

  async function save(patch: ProfilePatch) {
    // No profile in hand (first boot offline, or a snapshot cleared by a sign-out): read the
    // server's first. Building from defaults would replace the person's existing profile
    // (the server keeps one per owner) and wipe every field this patch doesn't carry.
    // A failed read fails the save rather than risk that.
    if (profile.get() === null) await load()
    const cur = profile.get()
    const pick = (k: keyof ProfilePatch, fallback: any) =>
      k in patch ? patch[k] : (cur ? (cur as any)[k] : fallback)
    const next = new User({
      ...(cur ? { id: cur.id } : {}),
      displayName: pick('displayName', 'You'),
      timezone: pick('timezone', 'UTC'),
      defaultCurrency: pick('defaultCurrency', 'USD'),
      units: pick('units', undefined),
      birthday: pick('birthday', undefined),
      weightKg: pick('weightKg', undefined),
      heightCm: pick('heightCm', undefined),
      gender: pick('gender', undefined),
      location: pick('location', undefined),
    })
    if (cur?.meta) next.meta = cur.meta
    remember(await repos.users.save(next))
  }

  /** Sign-out: forget the snapshot (it holds body facts) — the next account starts clean. */
  function clear() {
    storage.setItem(PROFILE_KEY, '')
    profile.set(null)
  }

  return { profile, load, adopt, restore, save, clear }
}
