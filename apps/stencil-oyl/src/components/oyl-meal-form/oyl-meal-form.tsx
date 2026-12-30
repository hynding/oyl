import { Component, Element, Event, Prop, State, Watch, h, type EventEmitter } from '@stencil/core'
import { Consumption, effectiveFacts, type Consumable, type ConsumableProduct, type DayKey, type Entry, type Units } from '@oyl/all-of-oyl'
import { effect } from '@oyl/all-of-oyl/client'
import { NUTRIENT_FIELDS, nutrientFields, readNutrients } from '../../nutrition/format.js'
import type { CatalogWriters, FoodPick, FoodSearchPort } from '../oyl-food-search/oyl-food-search.js'
import { errorText } from '../../lib/form-errors.js'

export interface MealWriter {
  add(entry: Entry): Promise<unknown>
}
export interface ConsumablesReader {
  all(): readonly Consumable[]
  /** Present on the real store; food search needs it to copy a pick into the catalog. */
  add?(c: Consumable): Promise<Consumable>
}
export interface ConsumableProductsReader {
  all(): readonly ConsumableProduct[]
  add?(p: ConsumableProduct): Promise<ConsumableProduct>
}

type Mode = 'catalog' | 'search' | 'adhoc'
const NO_PRODUCT = { value: '', label: '— no specific product —' }

/**
 * The meal composer: log from the shared catalog (optionally a specific product) or an
 * ad-hoc meal with its own nutrients; servings and a `when` prefilled to the shown day.
 * Builds the Consumption exactly as vanilla does (product → effective facts, catalog →
 * snapshot, ad-hoc → given nutrients). Native <form> over form-associated primitives.
 */
@Component({ tag: 'oyl-meal-form', styleUrl: 'oyl-meal-form.css', shadow: true })
export class OylMealForm {
  @Element() host!: HTMLElement

  @Prop() store!: MealWriter
  @Prop() consumables!: ConsumablesReader
  @Prop() consumableProducts?: ConsumableProductsReader
  /** The day new meals default to (the screen's shown day). */
  @Prop() day!: DayKey
  /** Display/entry units (water typed in fl oz when imperial; stored in ml). */
  @Prop() units: Units = 'metric'
  /** The food database; "Search" is offered only while it reports available. */
  @Prop() foodSearch?: FoodSearchPort

  /** A meal was logged through the store. */
  @Event() logged!: EventEmitter<void>

  @State() mode: Mode = 'catalog'
  @State() consumableId = ''
  @State() productId = ''
  @State() error = ''
  @State() when = ''
  @State() catalog: readonly Consumable[] = []
  @State() products: readonly ConsumableProduct[] = []
  @State() searchAvailable = false
  @State() status = ''

  private stop = () => {}

  componentWillLoad() {
    this.syncWhen()
    // Mirrors the catalogs; `all()` touches each store's revision, so this re-runs on adds/hydration.
    this.stop = effect(() => {
      this.catalog = this.consumables.all()
      this.products = this.consumableProducts?.all() ?? []
      if (!this.catalog.some((c) => c.id === this.consumableId)) this.consumableId = this.catalog[0]?.id ?? ''
    })
    const stopCatalog = this.stop
    const stopSearch = effect(() => {
      this.searchAvailable = this.foodSearch?.availability.get().available === true
      if (!this.searchAvailable && this.mode === 'search') this.mode = 'catalog'
    })
    this.stop = () => { stopCatalog(); stopSearch() }
  }

  /** Both catalog stores with their writers — what a search pick is copied through. */
  private writers(): CatalogWriters | undefined {
    const c = this.consumables
    const p = this.consumableProducts
    if (!c.add || !p?.add) return undefined
    return { consumables: c as CatalogWriters['consumables'], consumableProducts: p as CatalogWriters['consumableProducts'] }
  }

  disconnectedCallback() {
    this.stop()
  }

  @Watch('day')
  onDayChange() {
    this.syncWhen()
  }

  /** `${day}THH:MM` — the shown day at the current clock time (vanilla's rule). */
  private syncWhen() {
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    this.when = `${this.day.value}T${hh}:${mm}`
  }

  private field(name: string): (HTMLElement & { value: string }) | null {
    return this.host.shadowRoot?.querySelector(`ui-field[name="${name}"]`) as (HTMLElement & { value: string }) | null
  }

  private productsFor(consumableId: string): readonly ConsumableProduct[] {
    return this.products.filter((p) => p.consumableId === consumableId)
  }

  private onSubmit = (ev: Event) => {
    ev.preventDefault()
    if (this.mode !== 'search') void this.submit()
  }

  private onKeydown = (ev: KeyboardEvent) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
      ev.preventDefault()
      if (this.mode !== 'search') void this.submit()
    }
  }

  private onMode = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    this.mode = e.detail.value as Mode
    this.error = ''
    this.status = ''
  }

  /** A search pick: back to catalog mode with the copy (and its product) selected, ready to log. */
  private onPicked = (e: CustomEvent<FoodPick>) => {
    e.stopPropagation()
    const pick = e.detail
    this.mode = 'catalog'
    this.consumableId = pick.consumableId
    this.productId = pick.consumableProductId ?? ''
    this.status = pick.reused ? 'Already in your catalog — selected' : `Added ${pick.name} — ready to log`
  }

  private onConsumable = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    this.consumableId = e.detail.value
    this.productId = ''
  }

  private onProduct = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    this.productId = e.detail.value
  }

  private async submit() {
    this.error = ''
    try {
      const occurredAt = new Date(this.field('when')?.value ?? this.when)
      const servings = Number(this.field('servings')?.value ?? '1')
      let consumption: Consumption
      if (this.mode === 'adhoc') {
        const note = (this.field('note')?.value ?? '').trim()
        consumption = new Consumption({ occurredAt, nutrients: readNutrients(this.host.shadowRoot, this.units), servings, ...(note !== '' ? { note } : {}) })
      } else {
        const consumable = this.catalog.find((c) => c.id === this.consumableId)
        if (!consumable) throw new Error('Pick a consumable to log')
        const product = this.productId ? this.productsFor(consumable.id).find((p) => p.id === this.productId) : undefined
        consumption = product
          ? new Consumption({ occurredAt, nutrients: effectiveFacts(product, consumable) ?? consumable.facts, servings, consumableId: consumable.id, consumableProductId: product.id })
          : new Consumption({ occurredAt, consumable: { id: consumable.id, nutrients: consumable.facts }, servings })
      }
      await this.store.add(consumption)
      this.status = ''
      this.reset()
      this.logged.emit()
    } catch (err) {
      this.error = errorText(err)
    }
  }

  private reset() {
    const servings = this.field('servings')
    if (servings) servings.value = '1'
    for (const name of ['note', ...NUTRIENT_FIELDS.map(([k]) => k)]) { const f = this.field(name); if (f) f.value = '' }
    this.syncWhen()
  }

  render() {
    const catalog = this.mode === 'catalog'
    const writers = this.searchAvailable ? this.writers() : undefined
    const searching = this.mode === 'search' && writers !== undefined && this.foodSearch !== undefined
    const products = catalog ? this.productsFor(this.consumableId) : []
    const modes = [
      { value: 'catalog', label: 'From catalog' },
      ...(writers ? [{ value: 'search', label: 'Search foods' }] : []),
      { value: 'adhoc', label: 'Ad-hoc' },
    ]
    return (
      <ui-card>
        <form onSubmit={this.onSubmit} onKeyDown={this.onKeydown}>
          <ui-segment name="mode" label="Meal source" options={modes} value={this.mode} onUiChange={this.onMode} />
          {searching ? (
            <oyl-food-search
              store={this.foodSearch!}
              consumables={writers!.consumables}
              consumableProducts={writers!.consumableProducts}
              units={this.units}
              onPicked={this.onPicked}
            />
          ) : catalog ? (
            <div class="fields">
              <ui-select
                name="consumable"
                label="Consumable"
                options={this.catalog.map((c) => ({ value: c.id, label: c.name }))}
                value={this.consumableId}
                onUiChange={this.onConsumable}
              />
              {products.length > 0 && (
                <ui-select
                  name="consumableProduct"
                  label="Product (optional)"
                  options={[NO_PRODUCT, ...products.map((p) => ({ value: p.id, label: p.name }))]}
                  value={this.productId}
                  onUiChange={this.onProduct}
                />
              )}
            </div>
          ) : (
            <div class="fields">
              <ui-field name="note" label="Meal name" />
              <div class="nutrients">
                {nutrientFields(this.units).map(([key, label]) => <ui-field name={key} label={label} type="number" />)}
              </div>
            </div>
          )}
          {!searching && (
            <div class="row2">
              <ui-field name="servings" label="Servings" type="number" value="1" />
              <ui-field name="when" label="When" type="datetime-local" value={this.when} />
            </div>
          )}
          <p data-role="status" aria-live="polite">{this.status}</p>
          <p data-role="error" aria-live="polite">{this.error}</p>
          {!searching && (
            <div class="actions">
              <ui-button type="submit" variant="primary">Log it</ui-button>
            </div>
          )}
        </form>
      </ui-card>
    )
  }
}
