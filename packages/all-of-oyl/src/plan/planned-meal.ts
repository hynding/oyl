import { DayKey } from '../core/day-key.js'
import { DomainError } from '../core/domain-error.js'
import { Id } from '../core/id.js'
import { Plan, parsePlanBase, planBaseJSON } from '../core/plan.js'
import { type MealItem, type MealType, assertMealType, mealItemToJSON, parseMealItem } from '../nutrition/meal-item.js'

/**
 * What you intend to eat on a day; fulfilled by a Consumption. References one or more
 * Consumables by id with servings (`items`; the first is also `consumableId`/`servings`,
 * the plan row's own columns). A multi-food meal, its meal type and the template it came
 * from ride the row's `details` json. The grocery list aggregates servings per consumable
 * id across a range's planned meals.
 */
export class PlannedMeal extends Plan {
  /** Always equals `due` — a domain-named alias wired from one constructor source. */
  readonly day: DayKey
  readonly consumableId: Id
  readonly servings: number
  /** Every food in the meal (at least one; the first equals consumableId/servings). */
  readonly items: readonly MealItem[]
  readonly mealType?: MealType
  readonly templateId?: Id
  /** Tolerant reader: unknown JSON fields preserved through round-trips. Only ever spread into fresh object literals — never Object.assign or bracket-assign onto an existing object (prototype-pollution guard). */
  private readonly extra: Record<string, unknown>

  constructor(
    props: {
      id?: Id
      title: string
      day: DayKey
      /** A full Consumable works; reviving passes the stored snapshot id. */
      consumable?: { id: Id }
      consumableId?: Id
      servings?: number
      /** A multi-food meal; overrides consumable/consumableId/servings. */
      items?: readonly MealItem[]
      mealType?: MealType
      templateId?: Id
    },
    extra: Record<string, unknown> = {},
  ) {
    const { day, items, mealType, templateId, ...rest } = props
    const first = items !== undefined && items.length > 0 ? items[0]! : undefined
    if (items !== undefined && first === undefined) throw new DomainError('INVALID_QUANTITY', 'a planned meal needs at least one item')
    const { consumable, consumableId, servings = 1, ...base } = first
      ? { ...rest, consumable: undefined, consumableId: first.consumableId, servings: first.servings }
      : rest
    super('planned-meal', { ...base, due: day })
    if (consumable !== undefined && consumableId !== undefined && consumable.id !== consumableId) {
      throw new DomainError('INVALID_ID', `conflicting consumable provenance: ${consumable.id} vs ${consumableId}`)
    }
    const resolved = consumable?.id ?? consumableId
    if (resolved === undefined) {
      throw new DomainError('INVALID_ID', 'a planned meal references a consumable')
    }
    if (!Number.isFinite(servings) || servings <= 0) {
      throw new DomainError('INVALID_QUANTITY', `servings must be a positive finite number, got ${servings}`)
    }
    this.day = day
    this.consumableId = resolved
    this.servings = servings
    this.items = items !== undefined ? items.map((i) => parseMealItem(i)) : [{ consumableId: resolved, servings }]
    if (mealType !== undefined) this.mealType = assertMealType(mealType)
    if (templateId !== undefined) this.templateId = templateId
    this.extra = extra
  }

  toJSON(): Record<string, unknown> {
    return {
      ...this.extra,
      ...planBaseJSON(this),
      consumableId: this.consumableId,
      servings: this.servings,
      // Only a multi-food / typed / templated meal needs details; a simple one stays column-only.
      ...(this.items.length > 1 || this.mealType !== undefined || this.templateId !== undefined
        ? { details: {
            items: this.items.map(mealItemToJSON),
            ...(this.mealType !== undefined ? { mealType: this.mealType } : {}),
            ...(this.templateId !== undefined ? { templateId: this.templateId } : {}),
          } }
        : {}),
    }
  }

  static fromJSON(shape: unknown): PlannedMeal {
    const base = parsePlanBase(shape, 'planned-meal')
    const { consumableId, servings, details, ...extra } = base.rest
    if (typeof consumableId !== 'string' || typeof servings !== 'number' || base.due === undefined) {
      throw new DomainError('MALFORMED_JSON', 'not a planned-meal shape')
    }
    let parsedConsumableId: Id
    try {
      parsedConsumableId = Id.of(consumableId)
    } catch {
      throw new DomainError('MALFORMED_JSON', `planned-meal has a malformed consumableId: "${consumableId}"`)
    }
    let detailProps: { items?: MealItem[]; mealType?: MealType; templateId?: Id } = {}
    if (details !== undefined && details !== null) {
      if (typeof details !== 'object') throw new DomainError('MALFORMED_JSON', 'planned-meal details must be an object')
      const d = details as Record<string, unknown>
      if (d['items'] !== undefined && !Array.isArray(d['items'])) throw new DomainError('MALFORMED_JSON', 'planned-meal items must be a list')
      let templateId: Id | undefined
      try { templateId = typeof d['templateId'] === 'string' ? Id.of(d['templateId']) : undefined } catch {
        throw new DomainError('MALFORMED_JSON', 'planned-meal has a malformed templateId')
      }
      detailProps = {
        ...(Array.isArray(d['items']) ? { items: (d['items'] as unknown[]).map(parseMealItem) } : {}),
        ...(d['mealType'] !== undefined ? { mealType: assertMealType(d['mealType']) } : {}),
        ...(templateId !== undefined ? { templateId } : {}),
      }
    }
    const meal = new PlannedMeal(
      { id: base.id, title: base.title, day: base.due, consumableId: parsedConsumableId, servings, ...detailProps },
      extra,
    )
    meal.adoptBase(base)
    return meal
  }
}
