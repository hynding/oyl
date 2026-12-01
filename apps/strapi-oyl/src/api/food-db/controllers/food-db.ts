import type { Core } from '@strapi/strapi'
import { getByBarcode, getFood, getOylData, parseSearchParams, search, type OylDataHandle } from '../../../utils/oyl-data'

declare const strapi: Core.Strapi

/** A food id as oyl-data mints them; anything else cannot exist, so it is a plain 404. */
const FOOD_ID = /^(off|fdc|manual):[A-Za-z0-9_-]{1,64}$/
const BARCODE = /^\d{8,14}$/

/** Search answers change little within a release; foods never do. Per-user (behind auth), so private. */
const SEARCH_CACHE = 'private, max-age=300'
const FOOD_CACHE = 'private, max-age=86400'

/**
 * The handle, or a 503 in the Strapi error envelope. The reason the database is unavailable stays
 * in the server log (getOylData warns once) — it would leak a filesystem path.
 */
function handleOr503(ctx: any): OylDataHandle | undefined {
  const h = getOylData(strapi)
  if (!h) {
    ctx.status = 503
    ctx.body = { data: null, error: { status: 503, name: 'ServiceUnavailableError', message: 'Food database unavailable', details: {} } }
  }
  return h
}

export default {
  /** Always 200: `{ available: true, release, builtAt, schemaVersion, counts }` or `{ available: false }`. */
  async status(ctx: any) {
    const h = getOylData(strapi)
    ctx.body = { data: h ? h.status : { available: false } }
  },

  async search(ctx: any) {
    const p = parseSearchParams(ctx.query ?? {})
    if ('error' in p) return ctx.badRequest(p.error)
    const h = handleOr503(ctx)
    if (!h) return
    const { items, hasMore } = search(h.db, p.value)
    ctx.set('Cache-Control', SEARCH_CACHE)
    ctx.body = { data: items, meta: { page: p.value.page, pageSize: p.value.pageSize, hasMore, release: h.status.release } }
  },

  async findOne(ctx: any) {
    const id = String(ctx.params?.id ?? '')
    if (!FOOD_ID.test(id)) return ctx.notFound('Food not found')
    const h = handleOr503(ctx)
    if (!h) return
    const food = getFood(h.db, id)
    if (!food) return ctx.notFound('Food not found')
    ctx.set('Cache-Control', FOOD_CACHE)
    ctx.body = { data: food }
  },

  async barcode(ctx: any) {
    const code = String(ctx.params?.code ?? '')
    if (!BARCODE.test(code)) return ctx.badRequest('code must be 8–14 digits')
    const h = handleOr503(ctx)
    if (!h) return
    const food = getByBarcode(h.db, code)
    if (!food) return ctx.notFound('Food not found')
    ctx.set('Cache-Control', FOOD_CACHE)
    ctx.body = { data: food }
  },
}
