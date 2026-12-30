import { Component, Element, Event, Prop, State, Watch, h, type EventEmitter } from '@stencil/core'
import { PlannedWorkout, WorkoutRoutine, WORKOUT_SLOTS, progressExercise, toSlug, NAME_MAX, type DayKey, type Exercise, type Id, type Plan, type Units, type WorkoutSlot } from '@oyl/all-of-oyl'
import { effect } from '@oyl/all-of-oyl/client'
import { formatDayHeading, slotLabel } from '@oyl/all-of-oyl/format'

const SLOT_OPTIONS = [{ value: '', label: slotLabel(undefined) }, ...WORKOUT_SLOTS.map((s) => ({ value: s, label: slotLabel(s) }))]

export interface RoutinesStore {
  all(): readonly WorkoutRoutine[]
  save(r: WorkoutRoutine): Promise<WorkoutRoutine>
  remove(id: Id): Promise<unknown>
}
export interface PlanWriter {
  add(plan: Plan): Promise<unknown>
}

/** A routine the person owns (their private copies; the library is public). */
const isMine = (r: WorkoutRoutine) => r.toJSON()['visibility'] !== 'public'

/**
 * "Plan a workout": pick a routine from the library or your own, adjust its exercises
 * with steppers (and "Apply progression" for the routine's built-in step), then add it to
 * the shown day as a PlannedWorkout snapshot — or keep the adjusted version as your own
 * routine. Library entries never change from here.
 */
@Component({ tag: 'oyl-workout-planner', styleUrl: 'oyl-workout-planner.css', shadow: true })
export class OylWorkoutPlanner {
  @Element() host!: HTMLElement

  @Prop() routines!: RoutinesStore
  @Prop() planner!: PlanWriter
  @Prop() day!: DayKey
  @Prop() units: Units = 'metric'

  /** A workout was added to the plan. */
  @Event() planned!: EventEmitter<void>

  @State() catalog: readonly WorkoutRoutine[] = []
  @State() routineId = ''
  @State() exercises: Exercise[] = []
  @State() title = ''
  /** Time of day for the planned workout ('' = any time); kept across picks and days. */
  @State() slot: WorkoutSlot | '' = ''
  @State() error = ''
  @State() status = ''

  private stop = () => {}

  componentWillLoad() {
    this.stop = effect(() => {
      const all = this.routines.all()
      // The library first, then the person's own (both by name — the store sorts).
      this.catalog = [...all.filter((r) => !isMine(r)), ...all.filter(isMine)]
      if (!this.catalog.some((r) => r.id === this.routineId)) this.choose(this.catalog[0]?.id ?? '')
    })
  }

  disconnectedCallback() {
    this.stop()
  }

  @Watch('day')
  onDay() {
    this.status = ''
  }

  private choose(id: string) {
    const r = this.catalog.find((x) => x.id === id)
    this.routineId = id
    this.exercises = r ? [...r.exercises] : []
    this.title = r?.name ?? ''
    this.error = ''
  }

  private get selected(): WorkoutRoutine | undefined {
    return this.catalog.find((r) => r.id === this.routineId)
  }

  private field(name: string): (HTMLElement & { value: string }) | null {
    return this.host.shadowRoot?.querySelector(`ui-field[name="${name}"]`) as (HTMLElement & { value: string }) | null
  }

  private onRoutine = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    this.choose(e.detail.value)
    this.status = ''
  }

  private onSlot = (e: CustomEvent<{ value: string }>) => {
    e.stopPropagation()
    this.slot = (WORKOUT_SLOTS as readonly string[]).includes(e.detail.value) ? e.detail.value as WorkoutSlot : ''
  }

  private onExercises = (e: CustomEvent<Exercise[]>) => {
    e.stopPropagation()
    this.exercises = e.detail
    this.status = ''
  }

  private onProgress = () => {
    this.exercises = this.exercises.map(progressExercise)
    this.status = 'Progression applied'
  }

  private onReset = () => {
    this.choose(this.routineId)
    this.status = 'Back to the routine as saved'
  }

  private onPlan = () => { void this.plan() }
  private onSaveMine = () => { void this.saveMine() }
  private onDelete = () => { void this.deleteMine() }

  private async plan() {
    this.error = ''
    try {
      if (this.exercises.length === 0) throw new Error('Pick a routine to plan')
      // Capped: an over-long title would fail the backend's string column and wedge the outbox.
      const title = ((this.field('title')?.value ?? this.title).trim() || this.selected?.name || 'Workout').slice(0, NAME_MAX)
      await this.planner.add(new PlannedWorkout({
        title, day: this.day, exercises: this.exercises,
        ...(this.selected ? { routineId: this.selected.id } : {}),
        ...(this.slot !== '' ? { slot: this.slot } : {}),
      }))
      this.status = `Planned for ${formatDayHeading(this.day)}`
      this.planned.emit()
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err)
    }
  }

  private async saveMine() {
    this.error = ''
    try {
      const base = this.selected
      if (!base || this.exercises.length === 0) throw new Error('Pick a routine first')
      const name = (this.field('myName')?.value ?? '').trim()
      if (name === '') throw new Error('Name your routine')
      const mine = new WorkoutRoutine({
        name, slug: toSlug(name) || 'my_routine', category: base.category,
        ...(base.description !== undefined ? { description: base.description } : {}),
        exercises: this.exercises,
      }, { visibility: 'private' })
      const saved = await this.routines.save(mine)
      const f = this.field('myName'); if (f) f.value = ''
      this.choose(saved.id)
      this.status = `Saved "${saved.name}" to your routines`
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err)
    }
  }

  private async deleteMine() {
    const r = this.selected
    if (!r || !isMine(r)) return
    await this.routines.remove(r.id)
    this.status = `Deleted "${r.name}"`
  }

  render() {
    const selected = this.selected
    const mine = selected !== undefined && isMine(selected)
    const options = this.catalog.map((r) => ({ value: r.id as string, label: isMine(r) ? `${r.name} (mine)` : r.name }))
    return (
      <ui-card>
        <div class="planner">
          <h3>Plan a workout</h3>
          {this.catalog.length === 0 ? (
            <p class="empty" data-role="no-routines">No routines yet. An admin can publish the starter library from Status.</p>
          ) : (
            <div class="fields">
              <ui-select name="routine" label="Routine" options={options} value={this.routineId} onUiChange={this.onRoutine} />
              {selected?.description && <p class="description" data-role="description">{selected.description}</p>}
              <ui-field name="title" label="Title" value={this.title} />
              <ui-select name="slot" label="Time of day" options={SLOT_OPTIONS} value={this.slot} onUiChange={this.onSlot} />
            </div>
          )}
          {this.exercises.length > 0 && (
            <oyl-workout-editor exercises={this.exercises} units={this.units} onExercisesChange={this.onExercises} />
          )}
          <p data-role="error" aria-live="polite">{this.error}</p>
          <p data-role="status" aria-live="polite">{this.status}</p>
          {this.exercises.length > 0 && (
            <div class="actions">
              <ui-button data-act="progress" onClick={this.onProgress}>Apply progression</ui-button>
              <ui-button data-act="reset-routine" variant="ghost" onClick={this.onReset}>Reset</ui-button>
              <ui-button data-act="plan" variant="primary" onClick={this.onPlan}>Add to {formatDayHeading(this.day)}</ui-button>
            </div>
          )}
          {this.exercises.length > 0 && (
            <details>
              <summary>Save as my routine</summary>
              <div class="save-mine">
                <ui-field name="myName" label="Routine name" hint="Keeps these numbers as your own copy" />
                <ui-button data-act="save-mine" onClick={this.onSaveMine}>Save routine</ui-button>
                {mine && <ui-button data-act="delete-mine" variant="ghost" onClick={this.onDelete}>Delete "{selected!.name}"</ui-button>}
              </div>
            </details>
          )}
        </div>
      </ui-card>
    )
  }
}
