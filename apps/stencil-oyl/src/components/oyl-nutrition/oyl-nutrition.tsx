import { Component, Element, Prop, State, h } from '@stencil/core'
import { DayKey, mealConsumptions, mealNutrients, type Consumable, type Consumption, type Id, type Nutrients, type Plan, type PlannedMeal, type Units } from '@oyl/all-of-oyl'
import { signal, effect, now, type Signal } from '@oyl/all-of-oyl/client'
import { formatDayHeading, mealItemLine } from '@oyl/all-of-oyl/format'
import { isEditableTarget } from '../../lib/keys.js'
import { catalogMeta, mealLabel, tileValue, tiles } from '../../nutrition/format.js'
import type { FoodSearchPort } from '../oyl-food-search/oyl-food-search.js'
import type { ConsumablesReader, ConsumableProductsReader, MealWriter } from '../oyl-meal-form/oyl-meal-form.js'
import type { ConsumablesWriter } from '../oyl-consumable-form/oyl-consumable-form.js'
import type { MealTemplatesStore } from '../oyl-meal-planner/oyl-meal-planner.js'
import type { PlanWriter } from '../oyl-workout-planner/oyl-workout-planner.js'

export interface NutritionReader extends MealWriter {
  consumptionsOn(day: DayKey): readonly Consumption[]
  dailyNutrients(day: DayKey): Nutrients
  remove(id: Id): Promise<unknown>
}
export type ConsumablesStore = ConsumablesReader & ConsumablesWriter
export interface MealPlanner extends PlanWriter {
  agendaFor(day: DayKey): readonly Plan[]
  complete(id: Id, on: DayKey, entryId?: Id): Promise<unknown>
  remove(id: Id): Promise<unknown>
}

const ATE_THIS = { act: 'ate', label: 'Ate this' } as const
const SLOT_ORDER = ['breakfast', 'lunch', 'dinner', 'snack']
const SLOT_LABEL: Record<string, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' }

/**
 * The day-scoped nutrition screen: `oyl-day-nav` (dots on days with meals or planned meals),
 * five totals tiles, the day's planned meals by slot (planned vs logged calories; "Ate this"
 * logs every food and completes the plan), "Plan a meal" from the meal library, the meal
 * composer, the day's meals newest first, and the consumables catalog with an add form.
 */
@Component({ tag: 'oyl-nutrition', styleUrl: 'oyl-nutrition.css', shadow: true })
export class OylNutrition {
  @Element() host!: HTMLElement

  @Prop() store!: NutritionReader
  @Prop() consumables!: ConsumablesStore
  @Prop() consumableProducts?: ConsumableProductsReader
  /** Plans (planned meals live there, and show in the Planner agenda too). Optional: no plan section without it. */
  @Prop() planner?: MealPlanner
  @Prop() templates?: MealTemplatesStore
  @Prop() tz = 'UTC'
  /** Display/entry units from the profile (water in fl oz when imperial). */
  @Prop() units: Units = 'metric'
  /** The food database for the composer's "Search foods" mode. */
  @Prop() foodSearch?: FoodSearchPort

  @State() day!: DayKey
  @State() totals: Nutrients = {}
  @State() meals: readonly Consumption[] = []
  @State() catalog: readonly Consumable[] = []
  @State() plannedMeals: readonly PlannedMeal[] = []
  @State() announcement = ''

  private daySignal!: Signal<DayKey>
  private stop = () => {}

  componentWillLoad() {
    this.daySignal = signal(DayKey.from(now(), this.tz), (a, b) => a.equals(b))
    // One effect: the day, the journal's revision (through its reads) and the catalog's.
    this.stop = effect(() => {
      const day = this.daySignal.get()
      this.day = day
      this.totals = this.store.dailyNutrients(day)
      this.meals = [...this.store.consumptionsOn(day)].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
      this.catalog = this.consumables.all()
      this.plannedMeals = this.mealsPlannedOn(day)
    })
  }

  connectedCallback() {
    this.host.addEventListener('keydown', this.onKeydown)
  }

  disconnectedCallback() {
    this.host.removeEventListener('keydown', this.onKeydown)
    this.stop()
  }

  private onKeydown = (e: KeyboardEvent) => {
    if (isEditableTarget(e)) return
    if (e.key === 'ArrowLeft') this.go(-1)
    else if (e.key === 'ArrowRight') this.go(1)
  }

  private go(delta: number) {
    this.setDay(this.daySignal.get().addDays(delta))
    void (this.host.shadowRoot?.querySelector('oyl-day-nav') as HTMLOylDayNavElement | null)?.focusHeading()
  }

  private setDay(day: DayKey) {
    this.daySignal.set(day)
    this.announcement = `Showing ${formatDayHeading(day)}`
  }

  private onDayChange = (e: CustomEvent<DayKey>) => {
    e.stopPropagation()
    this.setDay(e.detail)
  }

  private onRemove = (e: CustomEvent<Id>) => {
    e.stopPropagation()
    void this.store.remove(e.detail)
    this.announcement = 'Meal deleted'
  }

  private onLogged = (e: Event) => {
    e.stopPropagation()
    this.announcement = 'Meal logged'
  }

  private onWater = (e: Event) => {
    e.stopPropagation()
    this.announcement = 'Water logged'
  }

  private onAdded = (e: Event) => {
    e.stopPropagation()
    this.announcement = 'Consumable added'
  }

  /** Discriminate on `.kind`; by slot (breakfast → snack), then title. Canceled plans are hidden. */
  private mealsPlannedOn(day: DayKey): PlannedMeal[] {
    if (!this.planner) return []
    const slot = (m: PlannedMeal) => (m.mealType ? SLOT_ORDER.indexOf(m.mealType) : SLOT_ORDER.length)
    return (this.planner.agendaFor(day).filter((p) => p.kind === 'planned-meal' && p.status !== 'canceled') as PlannedMeal[])
      .sort((a, b) => slot(a) - slot(b) || a.title.localeCompare(b.title))
  }

  private marked = (d: DayKey) => this.store.consumptionsOn(d).length > 0 || this.mealsPlannedOn(d).length > 0

  private food = (id: Id) => this.catalog.find((c) => c.id === id)

  /** Meals whose "Ate this" is in flight: a second click must not log the foods twice. */
  private eating = new Set<Id>()

  /**
   * Log every food of the meal (at now on today, else noon of that day in the profile's tz),
   * then complete the plan with the first. The meal is claimed for the whole call, so a
   * repeat click while it runs is ignored.
   */
  private async ateThis(m: PlannedMeal) {
    if (!this.planner || this.eating.has(m.id)) return
    this.eating.add(m.id)
    try {
      const clock = now()
      const at = DayKey.from(clock, this.tz).equals(m.day) ? clock : m.day.noonIn(this.tz)
      const { consumptions, missing } = mealConsumptions(m.items, this.food, at)
      if (consumptions.length === 0) {
        this.announcement = `Can't log ${m.title}: its foods are no longer in the catalog`
        return
      }
      for (const c of consumptions) await this.store.add(c)
      await this.planner.complete(m.id, m.day, consumptions[0]!.id)
      this.announcement = missing > 0 ? `${m.title} logged (${missing} unknown food${missing === 1 ? '' : 's'} skipped)` : `${m.title} logged`
    } catch {
      this.announcement = `Couldn't log ${m.title}. Check the day's meals before trying again.`
    } finally {
      this.eating.delete(m.id)
    }
  }

  private onMealAct = (e: CustomEvent<{ act: string; itemId: string }>) => {
    e.stopPropagation()
    const m = this.plannedMeals.find((x) => x.id === e.detail.itemId)
    if (m && e.detail.act === ATE_THIS.act && m.status === 'open') void this.ateThis(m)
  }

  private onMealRemove = (e: CustomEvent<string>) => {
    e.stopPropagation()
    if (!this.planner) return
    this.planner.remove(e.detail as Id).then(
      () => { this.announcement = 'Planned meal removed' },
      () => { this.announcement = "Couldn't remove the planned meal" },
    )
  }

  private onPlanned = (e: Event) => {
    e.stopPropagation()
    this.announcement = 'Meal planned'
  }

  private kcal(m: PlannedMeal): number | undefined {
    return mealNutrients(m.items, this.food).totals.calories
  }

  /** "Planned 1,850 kcal · logged 1,200 kcal" over the day's not-canceled planned meals. */
  private plannedSummary(): string {
    if (this.plannedMeals.length === 0) return ''
    const planned = this.plannedMeals.reduce((sum, m) => sum + (this.kcal(m) ?? 0), 0)
    const logged = this.totals.calories ?? 0
    return `Planned ${Math.round(planned).toLocaleString()} kcal · logged ${Math.round(logged).toLocaleString()} kcal`
  }

  render() {
    const day = this.day
    const today = DayKey.from(now(), this.tz)
    const heading = formatDayHeading(day)
    const namesById = new Map(this.catalog.map((c) => [c.id as string, c.name]))
    return (
      <div class="screen">
        <oyl-day-nav day={day} today={today} marked={this.marked} announcement={this.announcement} onDayChange={this.onDayChange} />
        <div class="totals" data-role="totals" role="group" aria-label="Daily totals">
          {tiles(this.units).map(([key, unit]) => {
            const value = tileValue(this.totals, key, this.units)
            return (
              <div class="tile" aria-label={`${value} ${unit}`}>
                <b>{value}</b>
                <small>{unit}</small>
              </div>
            )
          })}
        </div>
        {this.plannedMeals.length > 0 && (
          <section data-role="planned-meals" aria-label="Planned meals">
            <h3>Planned meals</h3>
            <div class="summary" data-role="planned-summary">{this.plannedSummary()}</div>
            <ol>
              {this.plannedMeals.map((m) => {
                const kcal = this.kcal(m)
                const slot = m.mealType ? `${SLOT_LABEL[m.mealType]}: ` : ''
                return (
                  <li key={`${m.id}:${m.status}`}>
                    <oyl-item-row
                      itemId={m.id}
                      label={`${slot}${m.title}`}
                      lines={m.items.map((i) => mealItemLine(i, this.food(i.consumableId)))}
                      value={m.status === 'done' ? 'Eaten' : kcal !== undefined ? `${Math.round(kcal)} kcal` : undefined}
                      tone={m.status === 'done' ? 'ok' : undefined}
                      removeLabel={`Remove planned meal ${m.title}`}
                      action={m.status === 'open' ? ATE_THIS : undefined}
                      onAct={this.onMealAct}
                      onRemove={this.onMealRemove}
                    />
                  </li>
                )
              })}
            </ol>
          </section>
        )}
        {this.planner && this.templates && (
          <oyl-meal-planner templates={this.templates} consumables={this.consumables} planner={this.planner} day={day} units={this.units} onPlanned={this.onPlanned} />
        )}
        <oyl-water-log store={this.store} day={day} units={this.units} onLogged={this.onWater} />
        <oyl-meal-form store={this.store} consumables={this.consumables} consumableProducts={this.consumableProducts} foodSearch={this.foodSearch} day={day} units={this.units} onLogged={this.onLogged} />
        {this.meals.length > 0 ? (
          <ol>
            {this.meals.map((c) => (
              <li key={c.id}>
                <oyl-meal-row consumption={c} label={mealLabel(c, namesById)} units={this.units} onRemove={this.onRemove} />
              </li>
            ))}
          </ol>
        ) : (
          <div class="empty" data-role="empty">No meals logged for {heading}. Log one above.</div>
        )}
        <section class="catalog-section">
          <div class="section-label">Consumables</div>
          <details class="new">
            <summary>New consumable</summary>
            <oyl-consumable-form store={this.consumables} units={this.units} onAdded={this.onAdded} />
          </details>
          {/* Collapsed: the whole catalog under the day made the screen many screens long. */}
          <details class="all">
            <summary>All foods ({this.catalog.length})</summary>
            <ol class="catalog">
              {this.catalog.map((c) => (
                <li key={c.id}>
                  <span class="name">{c.name}</span>
                  <span class="meta">{catalogMeta(c, this.units)}</span>
                </li>
              ))}
            </ol>
          </details>
        </section>
      </div>
    )
  }
}
