import { Component, Element, Event, Prop, State, Watch, h, type EventEmitter } from '@stencil/core'
import { MEAL_TYPES, MealTemplate, PlannedMeal, mealNutrients, toSlug, NAME_MAX, type Consumable, type DayKey, type Id, type MealItem, type MealType, type Units } from '@oyl/all-of-oyl'
import { effect } from '@oyl/all-of-oyl/client'
import { formatDayHeading, formatNutrients } from '@oyl/all-of-oyl/format'
import type { ConsumablesReader } from '../oyl-meal-form/oyl-meal-form.js'
import type { PlanWriter } from '../oyl-workout-planner/oyl-workout-planner.js'

export interface MealTemplatesStore {
  all(): readonly MealTemplate[]
  save(t: MealTemplate): Promise<MealTemplate>
  remove(id: Id): Promise<unknown>
}

/** A template the person owns (their private copies; the library is public). */
const isMine = (t: MealTemplate) => t.toJSON()['visibility'] !== 'public'
const TYPE_LABEL: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' }
const BUILD_OWN = ''

/**
 * "Plan a meal": pick the meal slot, start from a library meal, one of your own or an empty
 * plate, adjust servings (½ steps), swap or add foods, then add it to the shown day as a
 * PlannedMeal snapshot — or keep the adjusted meal as your own. Live totals for the plate.
 * Library entries never change from here.
 */
@Component({ tag: 'oyl-meal-planner', styleUrl: 'oyl-meal-planner.css', shadow: true })
export class OylMealPlanner {
  @Element() host!: HTMLElement

  @Prop() templates!: MealTemplatesStore
  @Prop() consumables!: ConsumablesReader
  @Prop() planner!: PlanWriter
  @Prop() day!: DayKey
  @Prop() units: Units = 'metric'

  /** A meal was added to the plan. */
  @Event() planned!: EventEmitter<void>

  @State() all: readonly MealTemplate[] = []
  @State() catalog: readonly Consumable[] = []
  @State() mealType: MealType = 'breakfast'
  @State() templateId = BUILD_OWN
  @State() items: MealItem[] = []
  @State() title = ''
  @State() error = ''
  @State() status = ''
  /** A plan / save is in flight: its button is disabled so a double click can't add two. */
  @State() busy = false
  /** "Delete my meal" asks once before deleting. */
  @State() confirmingDelete = false

  private stops: (() => void)[] = []
  private started = false

  componentWillLoad() {
    // Templates and the foods catalog in separate effects: a new consumable must never
    // reset the plate being built.
    this.stops.push(effect(() => {
      const all = this.templates.all()
      this.all = [...all.filter((t) => !isMine(t)), ...all.filter(isMine)]
      const gone = this.templateId !== BUILD_OWN && !this.all.some((t) => t.id === this.templateId)
      // Untouched empty plate when the library arrives (or first load), or the chosen template went away.
      const untouched = this.templateId === BUILD_OWN && this.items.length === 0
      if (!this.started || gone || untouched) {
        this.started = true
        this.choose(this.forType(this.mealType)[0]?.id ?? BUILD_OWN)
      }
    }))
    this.stops.push(effect(() => {
      this.catalog = [...this.consumables.all()].sort((a, b) => a.name.localeCompare(b.name))
    }))
  }

  disconnectedCallback() {
    for (const stop of this.stops) stop()
  }

  @Watch('day')
  onDay() {
    this.status = ''
  }

  private forType(type: MealType): MealTemplate[] {
    return this.all.filter((t) => t.mealType === type)
  }

  private choose(id: string) {
    const t = this.all.find((x) => x.id === id)
    this.templateId = t ? id : BUILD_OWN
    this.items = t ? [...t.items] : []
    this.title = t?.name ?? TYPE_LABEL[this.mealType]
    this.error = ''
    this.confirmingDelete = false
  }

  private get selected(): MealTemplate | undefined {
    return this.all.find((t) => t.id === this.templateId)
  }

  private field(name: string): (HTMLElement & { value: string }) | null {
    return this.host.shadowRoot?.querySelector(`ui-field[name="${name}"]`) as (HTMLElement & { value: string }) | null
  }

  private onType = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    this.mealType = e.detail.value as MealType
    this.choose(this.forType(this.mealType)[0]?.id ?? BUILD_OWN)
    this.status = ''
  }

  private onTemplate = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    this.choose(e.detail.value)
    this.status = ''
  }

  private onItems = (e: CustomEvent<MealItem[]>) => {
    e.stopPropagation()
    this.items = e.detail
    this.status = ''
  }

  private onReset = () => {
    this.choose(this.templateId)
    this.status = this.selected ? 'Back to the meal as saved' : 'Plate cleared'
  }

  private onPlan = () => { void this.plan() }
  private onSaveMine = () => { void this.saveMine() }
  private onAskDelete = () => { this.confirmingDelete = true }
  private onCancelDelete = () => { this.confirmingDelete = false }
  private onDelete = () => { void this.deleteMine() }

  private async plan() {
    if (this.busy) return
    this.busy = true
    this.error = ''
    try {
      if (this.items.length === 0) throw new Error('Add a food to plan this meal')
      // Capped: an over-long title would fail the backend's string column and wedge the outbox.
      const title = ((this.field('title')?.value ?? this.title).trim() || this.selected?.name || TYPE_LABEL[this.mealType]).slice(0, NAME_MAX)
      await this.planner.add(new PlannedMeal({
        title, day: this.day, items: this.items, mealType: this.mealType,
        ...(this.selected ? { templateId: this.selected.id } : {}),
      }))
      this.status = `${TYPE_LABEL[this.mealType]} planned for ${formatDayHeading(this.day)}`
      this.planned.emit()
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err)
    } finally {
      this.busy = false
    }
  }

  private async saveMine() {
    if (this.busy) return
    this.busy = true
    this.error = ''
    try {
      if (this.items.length === 0) throw new Error('Add a food first')
      const name = (this.field('myName')?.value ?? '').trim()
      if (name === '') throw new Error('Name your meal')
      const base = this.selected
      const mine = new MealTemplate({
        name, slug: toSlug(name) || 'my_meal', mealType: this.mealType, items: this.items,
        ...(base?.notes !== undefined ? { notes: base.notes } : {}),
      }, { visibility: 'private' })
      const saved = await this.templates.save(mine)
      const f = this.field('myName'); if (f) f.value = ''
      this.choose(saved.id)
      this.status = `Saved "${saved.name}" to your meals`
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err)
    } finally {
      this.busy = false
    }
  }

  private async deleteMine() {
    const t = this.selected
    if (!t || !isMine(t)) return
    this.confirmingDelete = false
    try {
      await this.templates.remove(t.id)
      this.status = `Deleted "${t.name}"`
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err)
    }
  }

  render() {
    const selected = this.selected
    const mine = selected !== undefined && isMine(selected)
    const typeOptions = MEAL_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))
    const options = [
      ...this.forType(this.mealType).map((t) => ({ value: t.id as string, label: isMine(t) ? `${t.name} (mine)` : t.name })),
      { value: BUILD_OWN, label: 'Build my own' },
    ]
    const byId = new Map(this.catalog.map((c) => [c.id as string, c]))
    const { totals, missing } = mealNutrients(this.items, (id) => byId.get(id))
    const totalsText = formatNutrients(totals, this.units)
    return (
      <ui-card>
        <div class="planner">
          <h3>Plan a meal</h3>
          <div class="fields">
            <ui-select name="mealType" label="Meal" options={typeOptions} value={this.mealType} onUiChange={this.onType} />
            <ui-select name="template" label="Start from" options={options} value={this.templateId} onUiChange={this.onTemplate} />
          </div>
          {selected?.notes && <p class="notes" data-role="notes">{selected.notes}</p>}
          {this.all.length === 0 && <p class="notes" data-role="no-templates">No meals in the library yet. An admin can publish the starter library from Status.</p>}
          <ui-field name="title" label="Title" value={this.title} />
          {this.catalog.length === 0 ? (
            <p class="notes" data-role="no-foods">Add a consumable below to build a meal.</p>
          ) : (
            <oyl-meal-items-editor items={this.items} catalog={this.catalog} onItemsChange={this.onItems} />
          )}
          {this.items.length > 0 && (
            <p class="totals" data-role="meal-totals">
              {totalsText !== '' ? totalsText : 'No nutrition facts'}{missing > 0 ? ` (excludes ${missing} unknown food${missing === 1 ? '' : 's'})` : ''}
            </p>
          )}
          <p data-role="error" aria-live="polite">{this.error}</p>
          <p data-role="status" aria-live="polite">{this.status}</p>
          <div class="actions">
            <ui-button data-act="reset-meal" variant="ghost" onClick={this.onReset}>Reset</ui-button>
            <ui-button data-act="plan-meal" variant="primary" disabled={this.items.length === 0 || this.busy} onClick={this.onPlan}>Add to {formatDayHeading(this.day)}</ui-button>
          </div>
          {this.items.length > 0 && (
            <details>
              <summary>Save as my meal</summary>
              <div class="save-mine">
                <ui-field name="myName" label="Meal name" hint="Keeps these foods and servings as your own meal" />
                <ui-button data-act="save-meal" disabled={this.busy} onClick={this.onSaveMine}>Save meal</ui-button>
                {mine && !this.confirmingDelete && <ui-button data-act="delete-meal" variant="ghost" onClick={this.onAskDelete}>Delete "{selected!.name}"</ui-button>}
                {mine && this.confirmingDelete && (
                  <div class="confirm" role="group" aria-label={`Delete "${selected!.name}"?`}>
                    <span>Delete "{selected!.name}" for good?</span>
                    <ui-button data-act="confirm-delete-meal" variant="danger" onClick={this.onDelete}>Delete</ui-button>
                    <ui-button data-act="cancel-delete-meal" variant="ghost" onClick={this.onCancelDelete}>Keep</ui-button>
                  </div>
                )}
              </div>
            </details>
          )}
        </div>
      </ui-card>
    )
  }
}
