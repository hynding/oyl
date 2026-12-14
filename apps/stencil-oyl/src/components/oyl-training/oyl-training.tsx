import { Component, Element, Prop, State, h } from '@stencil/core'
import { Activity, DayKey, WORKOUT_ACTIVITY, compareWorkouts, weekOf, workoutSession, type ActivitySession, type Entry, type Id, type Plan, type PlannedWorkout, type Units } from '@oyl/all-of-oyl'
import { signal, effect, now, type Signal, type RepeatWorkoutsResult } from '@oyl/all-of-oyl/client'
import { estimateMinutes } from '@oyl/all-of-oyl'
import { exerciseLine, formatDayHeading, workoutLabel } from '@oyl/all-of-oyl/format'
import { isEditableTarget } from '../../lib/keys.js'
import { repeatMessage, sessionLabel, sessionLines, sessionValue } from '../../training/format.js'
import type { ActivitiesStore, SessionWriter } from '../oyl-activity-form/oyl-activity-form.js'
import type { PlanWriter, RoutinesStore } from '../oyl-workout-planner/oyl-workout-planner.js'

export interface TrainingReader extends SessionWriter {
  entriesOn(day: DayKey): readonly Entry[]
  remove(id: Id): Promise<unknown>
}
export interface WorkoutPlanner extends PlanWriter {
  agendaFor(day: DayKey): readonly Plan[]
  complete(id: Id, on: DayKey, entryId?: Id): Promise<unknown>
  remove(id: Id): Promise<unknown>
  repeatWorkoutsWeek(day: DayKey, weeks: number, today: DayKey): Promise<RepeatWorkoutsResult>
}

const MARK_DONE = { act: 'done', label: 'Mark done' } as const
const REPEAT_WEEKS = Array.from({ length: 12 }, (_, i) => i + 1).map((n) => ({ value: String(n), label: `${n} week${n === 1 ? '' : 's'}` }))

/**
 * The day-scoped training screen: `oyl-day-nav` (dots on days with sessions or planned
 * workouts), the day's planned workouts (Mark done logs a "Workout" session and completes
 * the plan with it), "Plan a workout" from the routine library, a day summary
 * (sessions · minutes), the activity logger, and the day's sessions newest first.
 */
@Component({ tag: 'oyl-training', styleUrl: 'oyl-training.css', shadow: true })
export class OylTraining {
  @Element() host!: HTMLElement

  @Prop() store!: TrainingReader
  @Prop() activities!: ActivitiesStore
  /** Plans (planned workouts live there, and show in the Planner agenda too). */
  @Prop() planner!: WorkoutPlanner
  @Prop() routines!: RoutinesStore
  @Prop() tz = 'UTC'
  /** Display/entry units from the profile (distance in mi when imperial). */
  @Prop() units: Units = 'metric'

  @State() day!: DayKey
  @State() sessions: readonly ActivitySession[] = []
  @State() catalog: readonly Activity[] = []
  @State() workouts: readonly PlannedWorkout[] = []
  @State() announcement = ''
  @State() repeatWeeks = 4
  @State() repeatStatus = ''
  /** The shown Monday–Sunday week has planned workouts (so Repeat has something to copy). */
  @State() weekHasWorkouts = false
  @State() repeating = false
  /** The shown week's identity + its plans, to tell a real change from an unrelated effect run. */
  private weekPrint = ''

  private daySignal!: Signal<DayKey>
  private stop = () => {}

  componentWillLoad() {
    this.daySignal = signal(DayKey.from(now(), this.tz), (a, b) => a.equals(b))
    this.stop = effect(() => {
      const day = this.daySignal.get()
      this.day = day
      this.sessions = this.sessionsOn(day).sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
      this.catalog = this.activities.all()
      this.workouts = this.workoutsOn(day)
      const week = this.workoutsFrom(weekOf(day).start, 7)
      this.weekHasWorkouts = week.length > 0
      // The shown week or its plans changed: an earlier Repeat result no longer describes it.
      // (Not on unrelated runs — logging an activity must not wipe the message.)
      const print = `${weekOf(day).start.value}|${week.map((w) => `${w.id}:${w.status}`).join(',')}`
      if (print !== this.weekPrint) { this.weekPrint = print; this.repeatStatus = '' }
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

  /** The day's planned workouts in time-of-day order (morning, midday, evening, any time). */
  private workoutsOn(day: DayKey): PlannedWorkout[] {
    return (this.planner.agendaFor(day).filter((p) => p.kind === 'planned-workout') as PlannedWorkout[]).sort(compareWorkouts)
  }

  /** Planned workouts on every day of a range of `days` days starting at `start`. */
  private workoutsFrom(start: DayKey, days: number): PlannedWorkout[] {
    return Array.from({ length: days }, (_, i) => this.workoutsOn(start.addDays(i))).flat()
  }

  /**
   * Copy the shown Monday–Sunday week into the following weeks that have nothing planned yet
   * (the store owns the rules). One run at a time.
   */
  private async repeat() {
    if (this.repeating) return
    this.repeating = true
    const weeks = this.repeatWeeks
    const { start } = weekOf(this.daySignal.get())
    let status: string
    try {
      status = repeatMessage(await this.planner.repeatWorkoutsWeek(start, weeks, DayKey.from(now(), this.tz)))
    } catch (err) {
      status = `Could not repeat this week (${err instanceof Error ? err.message : String(err)})`
    } finally {
      this.repeating = false
    }
    // Only report under the week that was copied (the person may have moved on meanwhile).
    if (weekOf(this.daySignal.get()).start.equals(start)) this.repeatStatus = status
  }

  private onRepeat = () => { void this.repeat() }

  private onRepeatWeeks = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    const n = Number(e.detail.value)
    if (Number.isInteger(n) && n >= 1 && n <= 12) this.repeatWeeks = n
    this.repeatStatus = ''
  }

  /** Log the workout as one session against the "Workout" activity, then complete the plan with it. */
  private async markDone(w: PlannedWorkout) {
    const activity = this.catalog.find((a) => a.slug === WORKOUT_ACTIVITY.slug)
      ?? await this.activities.add(new Activity({ ...WORKOUT_ACTIVITY, defaultUnit: 'minutes' }, { visibility: 'private' }))
    // Today → now; another day → noon of that day in the profile's timezone (not the browser's).
    const clock = now()
    const at = DayKey.from(clock, this.tz).equals(w.day) ? clock : w.day.noonIn(this.tz)
    const session = workoutSession(w, activity, at)
    await this.store.add(session)
    await this.planner.complete(w.id, w.day, session.id)
    this.announcement = `${workoutLabel(w)} done`
  }

  private onWorkoutAct = (e: CustomEvent<{ act: string; itemId: string }>) => {
    e.stopPropagation()
    const w = this.workouts.find((x) => x.id === e.detail.itemId)
    if (w && e.detail.act === MARK_DONE.act && w.status === 'open') void this.markDone(w)
  }

  private onWorkoutRemove = (e: CustomEvent<string>) => {
    e.stopPropagation()
    void this.planner.remove(e.detail as Id)
      .catch(() => { this.announcement = 'Could not remove the planned workout' })
    this.announcement = 'Planned workout removed'
  }

  private onPlanned = (e: Event) => {
    e.stopPropagation()
    this.announcement = 'Workout planned'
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
    this.repeatStatus = ''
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

  private marked = (d: DayKey) => this.sessionsOn(d).length > 0 || this.workoutsOn(d).length > 0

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
        {this.workouts.length > 0 && (
          <section data-role="workouts" aria-label="Planned workouts">
            <h3>Planned workouts</h3>
            <ol>
              {this.workouts.map((w) => (
                <li key={`${w.id}:${w.status}`}>
                  <oyl-item-row
                    itemId={w.id}
                    label={workoutLabel(w)}
                    lines={w.exercises.map((x) => exerciseLine(x, this.units))}
                    value={w.status === 'done' ? 'Done' : `~${estimateMinutes(w.exercises)} min`}
                    tone={w.status === 'done' ? 'ok' : undefined}
                    removeLabel={`Remove planned workout ${workoutLabel(w)}`}
                    action={w.status === 'open' ? MARK_DONE : undefined}
                    onAct={this.onWorkoutAct}
                    onRemove={this.onWorkoutRemove}
                  />
                </li>
              ))}
            </ol>
          </section>
        )}
        {this.weekHasWorkouts && (
          <div class="repeat" data-role="repeat">
            <ui-select name="repeatWeeks" label="Repeat this week's workouts for" options={REPEAT_WEEKS} value={String(this.repeatWeeks)} onUiChange={this.onRepeatWeeks} />
            <ui-button data-act="repeat-week" disabled={this.repeating} onClick={this.onRepeat}>Repeat {this.repeatWeeks} week{this.repeatWeeks === 1 ? '' : 's'}</ui-button>
            <p data-role="repeat-status" aria-live="polite">{this.repeatStatus}</p>
          </div>
        )}
        <oyl-workout-planner routines={this.routines} planner={this.planner} day={day} units={this.units} onPlanned={this.onPlanned} />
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
