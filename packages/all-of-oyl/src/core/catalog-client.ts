import type { Id } from './id.js'
import type { Codec } from '../collections.js'
import type { ApiClient } from './api-client.js'
import type { WriteOutbox } from './write-outbox.js'
import { strapiRowToShape } from './strapi-row.js'

/**
 * Read-mostly client for catalog collections (shared reference data).
 * `create` is user-contributed: it enqueues via the outbox (no owner semantics
 * — that is enforced server-side). `remove` enqueues a delete the server honours only
 * for the entry's creator (a person's private copy); library entries are admin-managed.
 */
export interface CatalogClient<T> {
  search(q: string): Promise<T[]>
  list(): Promise<T[]>
  get(id: Id): Promise<T | undefined>
  /** Enqueues a catalog save mutation via the outbox — does not hit the network. */
  create(item: T): void
  /** Enqueues a delete via the outbox; the server refuses it unless the caller created the entry. */
  remove(id: Id): void
}

/**
 * Creates a CatalogClient<T> backed by an ApiClient and WriteOutbox.
 *
 * - Reads: api → codec.fromJSON (no caching — see comment below).
 * - `create`: optimistic via WriteOutbox; the app's flusher pushes it later.
 */
export function createCatalogClient<T extends { id: Id }>(deps: {
  path: string
  codec: Codec<T>
  api: ApiClient
  outbox: WriteOutbox
  // catalog read-caching is deferred — doing it correctly needs cache invalidation on create()
}): CatalogClient<T> {
  const { path, codec, api, outbox } = deps
  // Backend rows are raw Strapi shapes (numeric `id`, domain id under `recordId`);
  // normalize before decoding. Catalog types (e.g. Activity) carry no `kind`.
  const decode = (row: unknown): T => codec.fromJSON(strapiRowToShape(row))

  async function search(q: string): Promise<T[]> {
    const { data } = await api.find(path, { 'filters[name][$containsi]': q })
    return data.map(decode)
  }

  /**
   * Server rows with this path's still-queued writes laid over them, in queue order: a
   * refresh before the outbox drains must not make a just-created entry vanish (the next
   * "create if missing" would then make a duplicate) or bring back a just-deleted one.
   */
  async function list(): Promise<T[]> {
    const { data } = await api.find(path)
    return withQueuedWrites(data.map(decode), path, codec, outbox)
  }

  async function get(id: Id): Promise<T | undefined> {
    const raw = await api.findOne(path, id)
    if (raw === undefined) return undefined
    return decode(raw)
  }

  function create(item: T): void {
    outbox.enqueue({ entity: path, op: 'save', payload: codec.toJSON(item), baseUpdatedAt: null })
  }

  function remove(id: Id): void {
    outbox.enqueue({ entity: path, op: 'delete', payload: { id }, baseUpdatedAt: null })
  }

  return { search, list, get, create, remove }
}

/**
 * Lay a path's still-queued outbox writes over server rows, in queue order (saves replace
 * or add by id, deletes drop). Used wherever a catalog list is (re)read from the server.
 */
export function withQueuedWrites<T extends { id: Id }>(items: readonly T[], path: string, codec: Codec<T>, outbox: WriteOutbox): T[] {
  const byId = new Map<Id, T>(items.map((item) => [item.id, item]))
  for (const m of outbox.peekAll()) {
    if (m.entity !== path) continue
    const id = (m.payload as { id?: Id } | null)?.id
    if (id === undefined) continue
    if (m.op === 'delete') { byId.delete(id); continue }
    try { byId.set(id, codec.fromJSON(m.payload)) } catch { /* an undecodable queued write is the flusher's problem */ }
  }
  return [...byId.values()]
}
