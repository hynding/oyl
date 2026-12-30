import { Component, Element, Event, Prop, State, h, type EventEmitter } from '@stencil/core'
import { Consumption, type DayKey, type Units } from '@oyl/all-of-oyl'
import { fromEntry, unitLabel } from '@oyl/all-of-oyl/format'
import { waterPresets } from '../../nutrition/format.js'
import type { MealWriter } from '../oyl-meal-form/oyl-meal-form.js'
import { errorText } from '../../lib/form-errors.js'

/**
 * One-tap hydration: preset buttons (+250 / +500 ml, or +8 / +16 fl oz) and a custom
 * amount. Each logs a "Water" Consumption carrying only `waterMl`, so it lands in the
 * day's water tile and in Goals/Insights like any other nutrient.
 */
@Component({ tag: 'oyl-water-log', styleUrl: 'oyl-water-log.css', shadow: true })
export class OylWaterLog {
  @Element() host!: HTMLElement

  @Prop() store!: MealWriter
  /** The day water is logged on (the screen's shown day, at the current clock time). */
  @Prop() day!: DayKey
  @Prop() units: Units = 'metric'

  /** Water was logged through the store. */
  @Event() logged!: EventEmitter<void>

  @State() error = ''

  private at(): Date {
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    return new Date(`${this.day.value}T${hh}:${mm}`)
  }

  private async log(ml: number) {
    this.error = ''
    try {
      await this.store.add(new Consumption({ occurredAt: this.at(), nutrients: { waterMl: ml }, note: 'Water' }))
      this.logged.emit()
    } catch (err) {
      this.error = errorText(err)
    }
  }

  /** Preset clicks read `data-ml` at call time — a ui-* host keeps its first-render listener. */
  private onPreset = (e: Event) => {
    const ml = Number((e.currentTarget as HTMLElement).dataset.ml)
    void this.log(ml)
  }

  private onSubmit = (ev: Event) => {
    ev.preventDefault()
    const field = this.host.shadowRoot?.querySelector('ui-field[name="water"]') as (HTMLElement & { value: string }) | null
    const n = Number((field?.value ?? '').trim())
    if (!Number.isFinite(n) || n <= 0) { this.error = 'Enter a positive amount'; return }
    void this.log(fromEntry(n, 'volume', this.units)).then(() => { if (field && !this.error) field.value = '' })
  }

  render() {
    const unit = unitLabel('volume', this.units)
    return (
      <ui-card>
        <form class="water" onSubmit={this.onSubmit} aria-label="Log water">
          <span class="label">Water</span>
          <div class="presets">
            {waterPresets(this.units).map(([shown, ml]) => (
              <button type="button" class="preset" data-ml={String(ml)} onClick={this.onPreset}>+{shown} {unit}</button>
            ))}
          </div>
          <ui-field name="water" label={`Amount (${unit})`} type="number" />
          <ui-button type="submit">Add</ui-button>
          <p data-role="error" aria-live="polite">{this.error}</p>
        </form>
      </ui-card>
    )
  }
}
