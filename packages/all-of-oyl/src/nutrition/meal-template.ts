import { DomainError } from '../core/domain-error.js'
import { Id } from '../core/id.js'
import { type PersistedMeta, metaFromJSON, metaToJSON } from '../core/persisted-meta.js'
import { NAME_MAX, assertSlug } from '../core/slug.js'
import { type MealItem, type MealType, assertMealType, mealItemToJSON, parseMealItem } from './meal-item.js'

/**
 * A reusable meal ("Oatmeal with banana", "Chicken, rice and broccoli"): a catalog entry
 * (public library or a person's private copy) listing consumables with servings. Planning
 * one snapshots its items into a PlannedMeal, so library edits never rewrite a plan.
 */
export class MealTemplate {
  readonly id: Id
  readonly name: string
  readonly slug: string
  readonly mealType: MealType
  readonly items: readonly MealItem[]
  readonly notes?: string
  meta?: PersistedMeta
  /** Tolerant reader: unknown JSON fields preserved (e.g. `visibility`). Only ever spread into fresh object literals. */
  private readonly extra: Record<string, unknown>

  constructor(
    props: { id?: Id; name: string; slug: string; mealType: MealType; items: readonly MealItem[]; notes?: string },
    extra: Record<string, unknown> = {},
  ) {
    if (props.name.trim() === '') throw new DomainError('INVALID_QUANTITY', 'a meal template needs a name')
    if (props.name.trim().length > NAME_MAX || props.slug.length > NAME_MAX) throw new DomainError('INVALID_QUANTITY', `a meal name can be at most ${NAME_MAX} characters`)
    if (props.items.length === 0) throw new DomainError('INVALID_QUANTITY', 'a meal template needs at least one item')
    this.id = props.id ?? Id.create()
    this.name = props.name.trim()
    this.slug = assertSlug(props.slug)
    this.mealType = assertMealType(props.mealType)
    this.items = props.items.map((i) => parseMealItem(i))
    if (props.notes !== undefined && props.notes.trim() !== '') this.notes = props.notes.trim()
    this.extra = extra
  }

  toJSON(): Record<string, unknown> {
    return {
      ...this.extra,
      id: this.id,
      name: this.name,
      slug: this.slug,
      mealType: this.mealType,
      items: this.items.map(mealItemToJSON),
      ...(this.notes !== undefined ? { notes: this.notes } : {}),
      ...(this.meta ? { meta: metaToJSON(this.meta) } : {}),
    }
  }

  static fromJSON(shape: unknown): MealTemplate {
    if (typeof shape !== 'object' || shape === null) throw new DomainError('MALFORMED_JSON', 'not a MealTemplate shape')
    const { id, name, slug, mealType, items, notes, meta, ...extra } = shape as Record<string, unknown>
    if (typeof id !== 'string' || typeof name !== 'string' || typeof slug !== 'string' || !Array.isArray(items) ||
      (notes !== undefined && typeof notes !== 'string')) {
      throw new DomainError('MALFORMED_JSON', 'not a MealTemplate shape')
    }
    let parsedId: Id
    try { parsedId = Id.of(id) } catch { throw new DomainError('MALFORMED_JSON', 'MealTemplate has a malformed id') }
    const t = new MealTemplate(
      { id: parsedId, name, slug, mealType: assertMealType(mealType), items: items.map(parseMealItem), ...(notes !== undefined ? { notes } : {}) },
      extra,
    )
    if (meta !== undefined) t.meta = metaFromJSON(meta)
    return t
  }
}
