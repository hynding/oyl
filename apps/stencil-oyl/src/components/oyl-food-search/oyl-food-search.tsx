import { Component, Element, Event, Prop, State, h, type EventEmitter } from '@stencil/core'
import { SEED_SOURCES, servingOptions, type Consumable, type ConsumableProduct, type SeedFood, type SeedFoodSummary, type SeedServing, type Units } from '@oyl/all-of-oyl'
import { effect } from '@oyl/all-of-oyl/client'
import { foodResultMeta } from '../../nutrition/format.js'

type Kind = 'all' | 'product' | 'generic'

export interface FoodPick {
  consumableId: string
  consumableProductId?: string
  name: string
  reused: boolean
}

/** The slice of the client food-search store this component drives. */
export interface FoodSearchPort {
  availability: { get(): { available: boolean; release?: string } }
  search(q: { q: string; kind?: 'product' | 'generic'; page?: number }): Promise<{ items: SeedFoodSummary[]; hasMore: boolean }>
  get(id: string): Promise<SeedFood | undefined>
  copyToCatalog(food: SeedFood, servingKey: string, targets: CatalogWriters): Promise<FoodPick>
}
export interface CatalogWriters {
  consumables: { all(): readonly Consumable[]; add(c: Consumable): Promise<Consumable> }
  consumableProducts: { all(): readonly ConsumableProduct[]; add(p: ConsumableProduct): Promise<ConsumableProduct> }
}

const DEBOUNCE_MS = 250
const RELEASES = 'https://github.com/hynding/oyl-data/releases/tag/'

/**
 * Search the oyl-data food database and copy a pick into the catalog. Debounced (250 ms,
 * 2+ characters); a sequence number drops responses that arrive after a newer query's.
 * Picking expands that row in place (serving choice + Add to catalog). One delegated click
 * handler reads `data-act`/`data-id` at call time (ui-* hosts keep their first listener).
 * Deliberately no <details> and no submit button: it lives inside oyl-meal-form's <form>.
 */
@Component({ tag: 'oyl-food-search', styleUrl: 'oyl-food-search.css', shadow: true })
export class OylFoodSearch {
  @Element() host!: HTMLElement

  @Prop() store!: FoodSearchPort
  @Prop() consumables!: CatalogWriters['consumables']
  @Prop() consumableProducts!: CatalogWriters['consumableProducts']
  @Prop() units: Units = 'metric'

  /** A food was copied into (or found in) the catalog. */
  @Event() picked!: EventEmitter<FoodPick>

  @State() query = ''
  @State() kind: Kind = 'all'
  @State() items: SeedFoodSummary[] = []
  @State() page = 1
  @State() hasMore = false
  @State() searched = false
  @State() error = ''
  @State() release = ''
  @State() chosen: { food: SeedFood; options: SeedServing[]; servingKey: string } | null = null
  @State() busy = false

  private seq = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private stop = () => {}

  componentWillLoad() {
    this.stop = effect(() => {
      const a = this.store.availability.get()
      this.release = a.available && typeof a.release === 'string' ? a.release : ''
    })
  }

  disconnectedCallback() {
    this.stop()
    clearTimeout(this.timer)
  }

  private onQuery = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    this.query = e.detail.value
    clearTimeout(this.timer)
    if (this.query.trim().length < 2) {
      this.seq += 1 // drop anything in flight
      this.items = []; this.hasMore = false; this.searched = false; this.error = ''; this.chosen = null
      return
    }
    this.timer = setTimeout(() => void this.run(1), DEBOUNCE_MS)
  }

  private onKind = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    this.kind = e.detail.value as Kind
    clearTimeout(this.timer)
    if (this.query.trim().length >= 2) void this.run(1)
  }

  private onServing = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    if (this.chosen) this.chosen = { ...this.chosen, servingKey: e.detail.value }
  }

  private onClick = (ev: Event) => {
    const target = ev.composedPath().find((n): n is HTMLElement => n instanceof HTMLElement && n.dataset['act'] !== undefined)
    if (!target) return
    const act = target.dataset['act']
    if (act === 'pick') void this.pick(target.dataset['id'] ?? '')
    else if (act === 'add-food') void this.add()
    else if (act === 'cancel-food') this.chosen = null
    else if (act === 'more') void this.run(this.page + 1)
  }

  private async run(page: number) {
    const seq = (this.seq += 1)
    const q = this.query.trim()
    try {
      const res = await this.store.search({ q, ...(this.kind !== 'all' ? { kind: this.kind } : {}), page })
      if (seq !== this.seq) return
      this.items = page === 1 ? res.items : [...this.items, ...res.items]
      this.page = page
      this.hasMore = res.hasMore
      this.error = ''
      if (page === 1) this.chosen = null
    } catch {
      if (seq !== this.seq) return
      this.items = []; this.hasMore = false
      this.error = 'Food search is unavailable right now. Try again shortly.'
    } finally {
      if (seq === this.seq) this.searched = true
    }
  }

  private async pick(id: string) {
    this.error = ''
    try {
      const food = await this.store.get(id)
      if (!food) { this.error = 'That food is no longer in the database.'; return }
      const options = servingOptions(food)
      this.chosen = { food, options, servingKey: options[0]!.key }
    } catch {
      this.error = 'Could not load that food. Try again shortly.'
    }
  }

  private async add() {
    const chosen = this.chosen
    if (!chosen || this.busy) return
    this.busy = true
    try {
      const res = await this.store.copyToCatalog(chosen.food, chosen.servingKey, { consumables: this.consumables, consumableProducts: this.consumableProducts })
      this.chosen = null
      this.picked.emit(res)
    } catch (err) {
      this.error = err instanceof Error ? `Could not add it: ${err.message}` : 'Could not add it.'
    } finally {
      this.busy = false
    }
  }

  private renderChosen() {
    const c = this.chosen!
    return (
      <div class="chosen">
        {c.options.length > 1 && (
          <ui-select
            name="serving"
            label="Serving"
            options={c.options.map((o) => ({ value: o.key, label: o.label }))}
            value={c.servingKey}
            onUiChange={this.onServing}
          />
        )}
        {c.options.length === 1 && <span class="meta">Serving: {c.options[0]!.label}</span>}
        <div class="actions">
          <ui-button data-act="cancel-food" variant="ghost">Cancel</ui-button>
          <ui-button data-act="add-food" variant="primary" disabled={this.busy}>Add to catalog</ui-button>
        </div>
      </div>
    )
  }

  render() {
    const q = this.query.trim()
    return (
      <div class="food-search" onClick={this.onClick}>
        <ui-field name="foodQuery" label="Search foods" value={this.query} autocomplete="off" hint="Name, brand or barcode" onUiInput={this.onQuery} />
        <ui-segment
          name="foodKind"
          label="Kind"
          options={[{ value: 'all', label: 'All' }, { value: 'product', label: 'Products' }, { value: 'generic', label: 'Generic' }]}
          value={this.kind}
          onUiChange={this.onKind}
        />
        {this.error !== '' && <p data-role="food-error" aria-live="polite">{this.error}</p>}
        {this.items.length > 0 && (
          <ol class="food-results">
            {this.items.map((f) => (
              <li key={f.id}>
                <div class="hit">
                  <div>
                    <span class="name">{f.name}</span>
                    <span class="meta">{foodResultMeta(f, this.units)}</span>
                  </div>
                  <ui-button data-act="pick" data-id={f.id} variant="ghost">Pick</ui-button>
                </div>
                {this.chosen?.food.id === f.id && this.renderChosen()}
              </li>
            ))}
          </ol>
        )}
        {this.hasMore && <div class="more"><ui-button data-act="more" variant="ghost">More results</ui-button></div>}
        {this.searched && this.error === '' && this.items.length === 0 && q.length >= 2 && (
          <p data-role="food-empty" aria-live="polite">No foods match “{q}”.</p>
        )}
        <p data-role="food-attribution">
          <span>{SEED_SOURCES.off.text}</span>
          <span>{SEED_SOURCES.fdc.text}</span>
          {this.release !== '' && <a href={`${RELEASES}${this.release}`} rel="external noopener" target="_blank">Food database {this.release}</a>}
        </p>
      </div>
    )
  }
}
