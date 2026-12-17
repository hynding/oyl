import type { Core } from '@strapi/strapi'

const NOTE_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::note.note.${a}`)

const ACTIVITY_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::activity.activity.${a}`)
const MEAL_TEMPLATE_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::meal-template.meal-template.${a}`)
const WORKOUT_ROUTINE_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::workout-routine.workout-routine.${a}`)

const CONSUMABLE_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::consumable.consumable.${a}`)

const CONSUMABLE_PRODUCT_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::consumable-product.consumable-product.${a}`)

const CONSUMPTION_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::consumption.consumption.${a}`)

const ACCOUNT_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::account.account.${a}`)

const TRANSACTION_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::transaction.transaction.${a}`)

const BUDGET_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::budget.budget.${a}`)

const MEASUREMENT_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::measurement.measurement.${a}`)

const ACTIVITY_SESSION_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::activity-session.activity-session.${a}`)

const GOAL_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::goal.goal.${a}`)

const PLAN_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::plan.plan.${a}`)

/** The vault collections (personal, owner-scoped). */
const VAULT_ACTIONS = ['vault-document', 'possession', 'subscription', 'contact', 'gift-idea']
  .flatMap((t) => ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::${t}.${t}.${a}`))

const PROFILE_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::profile.profile.${a}`)

const BOOTSTRAP_ACTIONS = ['api::bootstrap.bootstrap.find']

const ACCESS_ACTIONS = ['api::access.access.find']

const GOOGLE_PUBLIC_ACTIONS = ['config', 'connect', 'callback'].map((a) => `api::google.google.${a}`)
// `config` is granted to BOTH roles: Strapi's JWT auth strategy does not fall back to the
// public role's grants when a request carries a Bearer token, so an authenticated client
// hitting /google/config would otherwise 403 instead of getting its always-200 answer.
const GOOGLE_AUTH_ACTIONS = ['config', 'connectUrl', 'driveToken', 'status', 'disconnect'].map((a) => `api::google.google.${a}`)

// The oyl-data food database. `status` goes to BOTH roles for the same reason as google `config`
// (the client probes it before and after sign-in); the data endpoints need a JWT.
const FOOD_DB_PUBLIC_ACTIONS = ['api::food-db.food-db.status']
const FOOD_DB_AUTH_ACTIONS = ['status', 'search', 'findOne', 'barcode'].map((a) => `api::food-db.food-db.${a}`)

async function grantRoleActions(strapi: Core.Strapi, roleType: string, actions: string[], label: string) {
  const role = (await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: roleType } })) as { id: number } | null
  if (!role) { strapi.log.warn(`[oyl] ${roleType} role not found; skipping ${label} permission grant`); return }
  for (const action of actions) {
    const existing = await strapi.db.query('plugin::users-permissions.permission').findOne({ where: { action, role: role.id } })
    if (!existing) await strapi.db.query('plugin::users-permissions.permission').create({ data: { action, role: role.id } })
  }
}

const PUBLIC_AUTH_ACTIONS = [
  'plugin::users-permissions.auth.register',
  'plugin::users-permissions.auth.callback',
]

async function grantPublicAuth(strapi: Core.Strapi) {
  const role = (await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'public' } })) as { id: number } | null
  if (!role) { strapi.log.warn('[oyl] public role not found; skipping auth permission grant'); return }
  for (const action of PUBLIC_AUTH_ACTIONS) {
    const existing = await strapi.db.query('plugin::users-permissions.permission').findOne({ where: { action, role: role.id } })
    if (!existing) await strapi.db.query('plugin::users-permissions.permission').create({ data: { action, role: role.id } })
  }
}

export default {
  register(_ctx: { strapi: Core.Strapi }) {},
  async bootstrap({ strapi }: { strapi: Core.Strapi }) {
    await grantPublicAuth(strapi)
    await grantRoleActions(strapi, 'authenticated', NOTE_ACTIONS, 'note')
    await grantRoleActions(strapi, 'authenticated', ACTIVITY_ACTIONS, 'activity')
    await grantRoleActions(strapi, 'authenticated', WORKOUT_ROUTINE_ACTIONS, 'workout-routine')
    await grantRoleActions(strapi, 'authenticated', MEAL_TEMPLATE_ACTIONS, 'meal-template')
    await grantRoleActions(strapi, 'authenticated', CONSUMABLE_ACTIONS, 'consumable')
    await grantRoleActions(strapi, 'authenticated', CONSUMABLE_PRODUCT_ACTIONS, 'consumable-product')
    await grantRoleActions(strapi, 'authenticated', CONSUMPTION_ACTIONS, 'consumption')
    await grantRoleActions(strapi, 'authenticated', ACCOUNT_ACTIONS, 'account')
    await grantRoleActions(strapi, 'authenticated', TRANSACTION_ACTIONS, 'transaction')
    await grantRoleActions(strapi, 'authenticated', BUDGET_ACTIONS, 'budget')
    await grantRoleActions(strapi, 'authenticated', MEASUREMENT_ACTIONS, 'measurement')
    await grantRoleActions(strapi, 'authenticated', ACTIVITY_SESSION_ACTIONS, 'activity-session')
    await grantRoleActions(strapi, 'authenticated', GOAL_ACTIONS, 'goal')
    await grantRoleActions(strapi, 'authenticated', PLAN_ACTIONS, 'plan')
    await grantRoleActions(strapi, 'authenticated', VAULT_ACTIONS, 'vault')
    await grantRoleActions(strapi, 'authenticated', PROFILE_ACTIONS, 'profile')
    await grantRoleActions(strapi, 'authenticated', BOOTSTRAP_ACTIONS, 'bootstrap')
    await grantRoleActions(strapi, 'authenticated', ACCESS_ACTIONS, 'access')
    await grantRoleActions(strapi, 'public', GOOGLE_PUBLIC_ACTIONS, 'google-public')
    await grantRoleActions(strapi, 'authenticated', GOOGLE_AUTH_ACTIONS, 'google')
    await grantRoleActions(strapi, 'public', FOOD_DB_PUBLIC_ACTIONS, 'food-db-public')
    await grantRoleActions(strapi, 'authenticated', FOOD_DB_AUTH_ACTIONS, 'food-db')
  },
}
