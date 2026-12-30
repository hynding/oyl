import { factories } from '@strapi/strapi'
import { stripNulls } from './strip-nulls'

/**
 * The owner-scoped CRUD controller every flat personal collection shares (the plan
 * controller's rules, factored out for the vault collections):
 * - reads are owner-only and drop null columns so rows decode straight through the codec;
 * - PUT /:id is an upsert keyed by the domain recordId that replaces the row (absent
 *   fields are written as null) and never reaches across owners (404, not 403, so a
 *   stray write never signs the client out);
 * - DELETE is owner-only.
 * `fields` is every writable domain column; anything else in the body is ignored.
 */
export function personalController(uid: string, fields: readonly string[]) {
  const pick = (body: Record<string, unknown>): Record<string, unknown> => {
    const data: Record<string, unknown> = {}
    for (const f of fields) data[f] = body[f] ?? null
    return data
  }

  return factories.createCoreController(uid as any, ({ strapi }) => {
    const query = () => strapi.db.query(uid as any)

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
        // recordId is globally unique: create only when the id exists nowhere.
        if (await query().findOne({ where: { recordId } })) return ctx.notFound()
        const row = await query().create({ data: { recordId, ...data, owner } })
        ctx.body = { data: stripNulls(row as Record<string, unknown>) }
      },

      async delete(ctx: any) {
        const owner = ctx.state.user?.id
        if (owner == null) return ctx.unauthorized()
        const existing = await query().findOne({ where: { recordId: String(ctx.params.id), owner: { id: owner } } })
        if (!existing) return ctx.notFound()
        await query().delete({ where: { id: existing.id, owner: { id: owner } } })
        ctx.status = 204
      },
    }
  })
}
