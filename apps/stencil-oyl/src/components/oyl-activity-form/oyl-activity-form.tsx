import { Component, Element, Event, Prop, State, Watch, h, type EventEmitter } from '@stencil/core'
import { Activity, ActivitySession, Quantity, toSlug, type DayKey, type Entry, type Units } from '@oyl/all-of-oyl'
import { effect } from '@oyl/all-of-oyl/client'
import { fromEntry, unitLabel } from '@oyl/all-of-oyl/format'
import { errorText } from '../../lib/form-errors.js'

export interface SessionWriter {
  add(entry: Entry): Promise<unknown>
}
export interface ActivitiesStore {
  all(): readonly Activity[]
  add(activity: Activity): Promise<Activity>
}

/** The select value that swaps the picker for a "new activity" name field. */
const NEW_ACTIVITY = '__new'

/**
 * The activity logger: pick an activity from the catalog (or name a new one, created in
 * the catalog on submit), minutes, optional distance and note, and a `when` prefilled to
 * the shown day. Logs one ActivitySession with `minutes`/`km` quantities.
 */
@Component({ tag: 'oyl-activity-form', styleUrl: 'oyl-activity-form.css', shadow: true })
export class OylActivityForm {
  @Element() host!: HTMLElement

  @Prop() store!: SessionWriter
  @Prop() activities!: ActivitiesStore
  /** The day new sessions default to (the screen's shown day). */
  @Prop() day!: DayKey
  /** Display/entry units (distance typed in mi when imperial; stored in km). */
  @Prop() units: Units = 'metric'

  /** A session was logged through the store. */
  @Event() logged!: EventEmitter<void>

  @State() activityId = ''
  @State() catalog: readonly Activity[] = []
  @State() error = ''
  @State() when = ''

  private stop = () => {}

  componentWillLoad() {
    this.syncWhen()
    this.stop = effect(() => {
      this.catalog = this.activities.all()
      if (this.activityId !== NEW_ACTIVITY && !this.catalog.some((a) => a.id === this.activityId)) {
        this.activityId = this.catalog[0]?.id ?? NEW_ACTIVITY
      }
    })
  }

  disconnectedCallback() {
    this.stop()
  }

  @Watch('day')
  onDayChange() {
    this.syncWhen()
  }

  private syncWhen() {
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    this.when = `${this.day.value}T${hh}:${mm}`
  }

  private field(name: string): (HTMLElement & { value: string }) | null {
    return this.host.shadowRoot?.querySelector(`ui-field[name="${name}"]`) as (HTMLElement & { value: string }) | null
  }

  private value(name: string): string {
    return (this.field(name)?.value ?? '').trim()
  }

  private onSubmit = (ev: Event) => {
    ev.preventDefault()
    void this.submit()
  }

  private onKeydown = (ev: KeyboardEvent) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
      ev.preventDefault()
      void this.submit()
    }
  }

  private onActivity = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    this.activityId = e.detail.value
    this.error = ''
  }

  /** A positive number from a field, undefined when blank; throws on junk. */
  private amount(name: string, label: string): number | undefined {
    const raw = this.value(name)
    if (raw === '') return undefined
    const n = Number(raw)
    if (!Number.isFinite(n) || n <= 0) throw new Error(`${label} must be a positive number`)
    return n
  }

  private async submit() {
    this.error = ''
    try {
      // Validate everything the session needs BEFORE a new activity is created, so a bad
      // field never leaves an orphan catalog entry behind.
      const minutes = this.amount('minutes', 'Minutes')
      const typedDistance = this.amount('distance', 'Distance')
      const km = typedDistance !== undefined ? fromEntry(typedDistance, 'distance', this.units) : undefined
      const occurredAt = new Date(this.value('when'))
      if (Number.isNaN(occurredAt.getTime())) throw new Error('Pick when it happened')
      if (minutes === undefined && km === undefined) throw new Error('Enter minutes or a distance')
      let activity: Activity | undefined
      if (this.activityId === NEW_ACTIVITY) {
        const name = this.value('newActivity')
        if (name === '') throw new Error('Name the new activity')
        activity = this.catalog.find((a) => a.name.toLowerCase() === name.toLowerCase())
          // Private: a name someone types is theirs, not the shared public library's.
          ?? await this.activities.add(new Activity({ name, slug: toSlug(name), defaultUnit: 'minutes' }, { visibility: 'private' }))
      } else {
        activity = this.catalog.find((a) => a.id === this.activityId)
      }
      if (!activity) throw new Error('Pick an activity to log')
      const note = this.value('note')
      const quantities = [
        ...(minutes !== undefined ? [Quantity.of(minutes, 'minutes')] : []),
        ...(km !== undefined ? [Quantity.of(km, 'km')] : []),
      ]
      await this.store.add(new ActivitySession({
        occurredAt,
        activity,
        quantities,
        ...(note !== '' ? { note } : {}),
      }))
      this.activityId = activity.id
      this.reset()
      this.logged.emit()
    } catch (err) {
      this.error = errorText(err)
    }
  }

  private reset() {
    for (const name of ['minutes', 'distance', 'note', 'newActivity']) { const f = this.field(name); if (f) f.value = '' }
    this.syncWhen()
  }

  render() {
    const creating = this.activityId === NEW_ACTIVITY
    return (
      <ui-card>
        <form onSubmit={this.onSubmit} onKeyDown={this.onKeydown}>
          <div class="fields">
            <ui-select
              name="activity"
              label="Activity"
              options={[...this.catalog.map((a) => ({ value: a.id as string, label: a.name })), { value: NEW_ACTIVITY, label: 'New activity…' }]}
              value={this.activityId}
              onUiChange={this.onActivity}
            />
            {creating && <ui-field name="newActivity" label="New activity name" hint="e.g. Run, Yoga, Push-ups" />}
          </div>
          <div class="row3">
            <ui-field name="minutes" label="Minutes" type="number" />
            <ui-field name="distance" label={`Distance (${unitLabel('distance', this.units)}, optional)`} type="number" />
            <ui-field name="when" label="When" type="datetime-local" value={this.when} />
          </div>
          <ui-field name="note" label="Note (optional)" />
          <p data-role="error" aria-live="polite">{this.error}</p>
          <div class="actions">
            <ui-button type="submit" variant="primary">Log activity</ui-button>
          </div>
        </form>
      </ui-card>
    )
  }
}
