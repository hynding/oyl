import { factories } from '@strapi/strapi'
import { stripNulls } from '../../../utils/strip-nulls'

const UID = 'api::profile.profile' as const

/** Every writable profile field (the User toJSON shape minus its id). */
const FIELDS = [
  'displayName', 'timezone', 'defaultCurrency', 'units', 'birthday', 'weightKg', 'heightCm', 'gender', 'location',
] as const

/** Body → row data: every known field, absent ones written as null (a PUT replaces the profile). */
function pick(body: Record<string, unknown>): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  for (const f of FIELDS) data[f] = body[f] ?? null
  return data
}

/**
 * The signed-in person's profile (display name, timezone, currency, units, body facts) —
 * the client's `users` collection. Owner-scoped like every personal type; normally one row.
 */
export default factories.createCoreController(UID, ({ strapi }) => {
  const query = () => strapi.db.query(UID)

  return {
    async find(ctx: any) {
      const owner = ctx.state.user?.id
      if (owner == null) return ctx.unauthorized()
      const rows = await query().findMany({ where: { owner: { id: owner } } })
      ctx.body = { data: (rows as Record<string, unknown>[]).map(stripNulls) }
    },

    async findOne(ctx: any) {
      const owner = ctx.state.user?.id
      if (owner == null) return ctx.unauthorized()
      const row = await query().findOne({ where: { recordId: String(ctx.params.id), owner: { id: owner } } })
      if (!row) return ctx.notFound()
      ctx.body = { data: stripNulls(row as Record<string, unknown>) }
    },

    async create(ctx: any) {
      const owner = ctx.state.user?.id
      if (owner == null) return ctx.unauthorized()
      const body = (ctx.request.body?.data ?? {}) as Record<string, unknown>
      const row = await query().create({ data: { recordId: body.recordId, ...pick(body), owner } })
      ctx.status = 201
      ctx.body = { data: stripNulls(row as Record<string, unknown>) }
    },

    // PUT /:id is an upsert keyed by the domain recordId (ctx.params.id). The client
    // only knows the domain id; it never sees Strapi's numeric id.
    async update(ctx: any) {
      const owner = ctx.state.user?.id
      if (owner == null) return ctx.unauthorized()
      const recordId = String(ctx.params.id)
      const data = pick((ctx.request.body?.data ?? {}) as Record<string, unknown>)
      const existing = await query().findOne({ where: { recordId, owner: { id: owner } } })
      if (existing) {
        const row = await query().update({ where: { id: existing.id, owner: { id: owner } }, data })
        ctx.body = { data: stripNulls(row as Record<string, unknown>) }
        return
      }
      // Not ours. If the recordId is already owned by someone else, refuse (404) — a
      // PUT must never reach across owners. recordId is globally unique, so a create
      // here is only safe when the id exists nowhere.
      const claimed = await query().findOne({ where: { recordId } })
      if (claimed) return ctx.notFound()
      const row = await query().create({ data: { recordId, ...data, owner } })
      ctx.body = { data: stripNulls(row as Record<string, unknown>) }
    },

    async delete(ctx: any) {
      const owner = ctx.state.user?.id
      if (owner == null) return ctx.unauthorized()
      const recordId = String(ctx.params.id)
      const existing = await query().findOne({ where: { recordId, owner: { id: owner } } })
      if (!existing) return ctx.notFound()
      await query().delete({ where: { id: existing.id, owner: { id: owner } } })
      ctx.status = 204
    },
  }
})
