/** The localStorage namespace for OYL. Nothing outside this prefix is ever touched. */
export const PREFIX = 'oyl/'
export const SCHEMA_VERSION_KEY = 'oyl/schema-version'
export const SETTINGS_KEY = 'oyl/settings'
export const AUTH_KEY = 'oyl/auth'
export const API_BASE_URL_KEY = 'oyl/api-base-url'
export const STORAGE_MODE_KEY = 'oyl/storage-mode'

/** Full storage key for a collection. */
export function dataKey(collection: string): string {
  return `oyl/data/${collection}`
}

/** Whether a localStorage key belongs to OYL. */
export function isOylKey(key: string): boolean {
  return key.startsWith(PREFIX)
}

export const CACHE_PREFIX = 'oyl/cache/'
/** Full localStorage key for a collection's offline cache. */
export function cacheKey(collection: string): string {
  return `${CACHE_PREFIX}${collection}`
}
/** Durable write-outbox key (online-first mutation queue). */
export const OUTBOX_KEY = 'oyl/write-outbox'
/** The account (auth user id) whose writes the outbox holds — see claimOutbox. */
export const OUTBOX_OWNER_KEY = 'oyl/write-outbox-owner'
/** Single-key bounded read-cache prefix (online-first). */
export const READ_CACHE_KEY = 'oyl/read-cache'
export const PROFILE_ID_KEY = 'oyl/profile-id'
/** Snapshot of the last loaded/saved profile (User toJSON), so boot can resolve tz/units without a request. */
export const PROFILE_KEY = 'oyl/profile'
export const TZ_RELOADED_KEY = 'oyl/tz-reloaded'
/** Last-known admin flag for the signed-in user (see session/access.ts). */
export const ACCESS_KEY = 'oyl/access'
/** Drive REST base-URL override (tests point the client at a fake server). */
export const DRIVE_BASE_URL_KEY = 'oyl/drive-base-url'
