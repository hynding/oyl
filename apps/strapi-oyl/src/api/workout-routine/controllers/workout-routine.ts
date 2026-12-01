import { factories } from '@strapi/strapi'
import { isAdminEmail } from '../../../utils/admins'
import { stripNulls } from '../../../utils/strip-nulls'

const UID = 'api::workout-routine.workout-routine' as const

type Body = { name?: string; slug?: string; category?: string; description?: string; exercises?: unknown; visibility?: string }

/**
 * Body → row data. Only admins (OYL_ADMIN_EMAILS) publish to the shared library: anyone
 * else's routine is stored private whatever the body says. camis-php-oyl's overlay
 * WorkoutRoutineApiController mirrors this rule.
 */
function rowData(body: Body, admin: boolean): Record<string, unknown> {
  return {
    name: body.name,
    slug: body.slug,
    category: body.category ?? 'other',
    description: body.description ?? null,
    exercises: body.exercises,
    visibility: admin && body.visibility === 'public' ? 'public' : 'private',
  }
}

/**
 * Workout routines — a catalog (public library + my private copies), like activities.
 * PUT /:id upserts by the domain recordId; only the creator may change an existing row.
 */
export default factories.createCoreController(UID, ({ strapi }) => {
  const query = () => strapi.db.query(UID)
  const visible = (me: unknown) => ({ $or: [{ visibility: 'public' }, { creator: { id: me } }] })
  const isAdmin = (ctx: any) => isAdminEmail(ctx.state.user?.email, process.env['OYL_ADMIN_EMAILS'])

  return {
    async find(ctx: any) {
      const me = ctx.state.user?.id
      if (me == null) return ctx.unauthorized()
      const rows = await query().findMany({ where: visible(me) })
      ctx.body = { data: (rows as Record<string, unknown>[]).map(stripNulls) }
    },

    async findOne(ctx: any) {
      const me = ctx.state.user?.id
      if (me == null) return ctx.unauthorized()
      const row = await query().findOne({ where: { recordId: String(ctx.params.id), ...visible(me) } })
      if (!row) return ctx.notFound()
      ctx.body = { data: stripNulls(row as Record<string, unknown>) }
    },

    async create(ctx: any) {
      const me = ctx.state.user?.id
      if (me == null) return ctx.unauthorized()
      const body = (ctx.request.body?.data ?? {}) as Body & { recordId?: string }
      const row = await query().create({ data: { recordId: body.recordId, ...rowData(body, isAdmin(ctx)), creator: me } })
      ctx.status = 201
      ctx.body = { data: stripNulls(row as Record<string, unknown>) }
    },

    async update(ctx: any) {
      const me = ctx.state.user?.id
      if (me == null) return ctx.unauthorized()
      const recordId = String(ctx.params.id)
      const data = rowData((ctx.request.body?.data ?? {}) as Body, isAdmin(ctx))
      const existing = await query().findOne({ where: { recordId, creator: { id: me } } })
      if (existing) {
        const row = await query().update({ where: { id: existing.id, creator: { id: me } }, data })
        ctx.body = { data: stripNulls(row as Record<string, unknown>) }
        return
      }
      // The shared library is admin-managed: any admin may update a PUBLIC row (re-publishing
      // the starter library from another admin account); its creator stays as it was.
      if (isAdmin(ctx)) {
        const library = await query().findOne({ where: { recordId, visibility: 'public' } })
        if (library) {
          const row = await query().update({ where: { id: library.id }, data })
          ctx.body = { data: stripNulls(row as Record<string, unknown>) }
          return
        }
      }
      // Otherwise a recordId that exists anywhere (someone else's routine, or a library row
      // for a non-admin) is refused — a PUT never reaches across creators.
      const claimed = await query().findOne({ where: { recordId } })
      if (claimed) return ctx.notFound()
      const row = await query().create({ data: { recordId, ...data, creator: me } })
      ctx.body = { data: stripNulls(row as Record<string, unknown>) }
    },

    async delete(ctx: any) {
      const me = ctx.state.user?.id
      if (me == null) return ctx.unauthorized()
      const recordId = String(ctx.params.id)
      const existing = await query().findOne({ where: { recordId, creator: { id: me } } })
      if (!existing) return ctx.notFound()
      await query().delete({ where: { id: existing.id, creator: { id: me } } })
      ctx.status = 204
    },
  }
})
