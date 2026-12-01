import { Component, Element, Prop, State, h } from '@stencil/core'
import { DayKey, type Activity, type ActivitySession, type Entry, type Id, type Units } from '@oyl/all-of-oyl'
import { signal, effect, now, type Signal } from '@oyl/all-of-oyl/client'
import { formatDayHeading } from '@oyl/all-of-oyl/format'
import { isEditableTarget } from '../../lib/keys.js'
import { sessionLabel, sessionLines, sessionValue } from '../../training/format.js'
import type { ActivitiesStore, SessionWriter } from '../oyl-activity-form/oyl-activity-form.js'

export interface TrainingReader extends SessionWriter {
  entriesOn(day: DayKey): readonly Entry[]
  remove(id: Id): Promise<unknown>
}

/**
 * The day-scoped training screen: `oyl-day-nav` (dots on days with sessions), a day
 * summary (sessions · minutes), the activity logger, and the day's sessions newest first
 * with inline delete.
 */
@Component({ tag: 'oyl-training', styleUrl: 'oyl-training.css', shadow: true })
export class OylTraining {
  @Element() host!: HTMLElement

  @Prop() store!: TrainingReader
  @Prop() activities!: ActivitiesStore
  @Prop() tz = 'UTC'
  /** Display/entry units from the profile (distance in mi when imperial). */
  @Prop() units: Units = 'metric'

  @State() day!: DayKey
  @State() sessions: readonly ActivitySession[] = []
  @State() catalog: readonly Activity[] = []
  @State() announcement = ''

  private daySignal!: Signal<DayKey>
  private stop = () => {}

  componentWillLoad() {
    this.daySignal = signal(DayKey.from(now(), this.tz), (a, b) => a.equals(b))
    this.stop = effect(() => {
      const day = this.daySignal.get()
      this.day = day
      this.sessions = this.sessionsOn(day).sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
      this.catalog = this.activities.all()
    })
  }

  connectedCallback() {
    this.host.addEventListener('keydown', this.onKeydown)
  }

  disconnectedCallback() {
    this.host.removeEventListener('keydown', this.onKeydown)
    this.stop()
  }

  /** Discriminate on `.kind` — the bundle's classes and a caller's may be different copies. */
  private sessionsOn(day: DayKey): ActivitySession[] {
    return this.store.entriesOn(day).filter((e) => e.kind === 'activity-session') as ActivitySession[]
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

  private onRemove = (e: CustomEvent<string>) => {
    e.stopPropagation()
    void this.store.remove(e.detail as Id)
    this.announcement = 'Session deleted'
  }

  private onLogged = (e: Event) => {
    e.stopPropagation()
    this.announcement = 'Activity logged'
  }

  private marked = (d: DayKey) => this.sessionsOn(d).length > 0

  private summary(): string {
    const n = this.sessions.length
    if (n === 0) return ''
    const minutes = this.sessions.reduce((sum, s) => sum + s.quantities.filter((q) => q.unit === 'minutes').reduce((m, q) => m + q.amount, 0), 0)
    return `${n} session${n === 1 ? '' : 's'}${minutes > 0 ? ` · ${Math.round(minutes)} min` : ''}`
  }

  render() {
    const day = this.day
    const today = DayKey.from(now(), this.tz)
    const heading = formatDayHeading(day)
    const namesById = new Map(this.catalog.map((a) => [a.id as string, a.name]))
    const summary = this.summary()
    return (
      <div class="screen">
        <oyl-day-nav day={day} today={today} marked={this.marked} announcement={this.announcement} onDayChange={this.onDayChange} />
        <oyl-activity-form store={this.store} activities={this.activities} day={day} units={this.units} onLogged={this.onLogged} />
        {summary !== '' && <div class="summary" data-role="summary">{summary}</div>}
        {this.sessions.length > 0 ? (
          <ol>
            {this.sessions.map((s) => {
              const label = sessionLabel(s, namesById)
              return (
                <li key={s.id}>
                  <oyl-item-row itemId={s.id} label={label} lines={sessionLines(s)} value={sessionValue(s, this.units)} onRemove={this.onRemove} />
                </li>
              )
            })}
          </ol>
        ) : (
          <div class="empty" data-role="empty">No activities logged for {heading}. Log one above.</div>
        )}
      </div>
    )
  }
}
