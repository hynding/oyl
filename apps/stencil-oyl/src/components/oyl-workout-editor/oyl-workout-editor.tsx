import { Component, Event, Prop, h, type EventEmitter } from '@stencil/core'
import type { Exercise, ExerciseField, Units } from '@oyl/all-of-oyl'
import { exerciseTarget, formatAmount, formatSeconds, stepExercise, stepperUnit } from '@oyl/all-of-oyl/format'

const FIELDS: readonly ExerciseField[] = ['sets', 'amount', 'load', 'restSeconds']

/**
 * The exercise list of a workout with − / + steppers per field: sets, the per-set target
 * (reps, seconds or distance), load, and rest. Steps happen in the person's units (5 lb or
 * 2.5 kg, 0.25 mi or 0.5 km) and are stored in SI. Purely controlled: emits the new list.
 */
@Component({ tag: 'oyl-workout-editor', styleUrl: 'oyl-workout-editor.css', shadow: true })
export class OylWorkoutEditor {
  @Prop() exercises: readonly Exercise[] = []
  @Prop() units: Units = 'metric'

  /** detail = the exercise list after a step. */
  @Event() exercisesChange!: EventEmitter<Exercise[]>

  /** One delegated handler: buttons carry data-index / data-field / data-dir. */
  private onClick = (ev: MouseEvent) => {
    const button = (ev.target as HTMLElement).closest('button[data-field]') as HTMLButtonElement | null
    if (!button || button.disabled) return
    const i = Number(button.dataset['index'])
    const field = button.dataset['field'] as ExerciseField
    const dir = button.dataset['dir'] === '-1' ? -1 : 1
    const current = this.exercises[i]
    if (!current) return
    const next = [...this.exercises]
    next[i] = stepExercise(current, field, dir, this.units)
    this.exercisesChange.emit(next)
  }

  private shown(e: Exercise, field: ExerciseField): string {
    if (field === 'sets') return String(e.sets)
    if (field === 'restSeconds') return e.restSeconds ? formatSeconds(e.restSeconds) : '–'
    if (field === 'load') return e.load !== undefined ? formatAmount(e.load, 'weight', this.units) : 'none'
    return exerciseTarget(e, this.units)
  }

  private label(e: Exercise, field: ExerciseField): string {
    if (field === 'sets') return 'Sets'
    if (field === 'restSeconds') return 'Rest'
    if (field === 'load') return 'Load'
    return e.target.kind === 'reps' ? 'Reps' : e.target.kind === 'seconds' ? 'Time' : 'Distance'
  }

  private atFloor(e: Exercise, field: ExerciseField): boolean {
    if (field === 'sets') return e.sets <= 1
    if (field === 'restSeconds') return !e.restSeconds
    if (field === 'load') return e.load === undefined
    return stepExercise(e, 'amount', -1, this.units) === e
  }

  render() {
    return (
      <ol onClick={this.onClick}>
        {this.exercises.map((e, i) => (
          <li data-role="exercise" key={`${i}:${e.name}`}>
            <div class="name">{e.name}</div>
            {e.cue && <p class="cue" data-role="cue">{e.cue}</p>}
            <div class="steppers">
              {FIELDS.map((field) => {
                const label = this.label(e, field)
                const unit = stepperUnit(e, field, this.units)
                return (
                  <div class="stepper" data-field={field}>
                    <span class="label">{label}</span>
                    <button type="button" data-index={i} data-field={field} data-dir="-1" disabled={this.atFloor(e, field)} aria-label={`Less ${label.toLowerCase()} (${unit}) for ${e.name}`}>−</button>
                    <output data-role="value" aria-live="polite">{this.shown(e, field)}</output>
                    <button type="button" data-index={i} data-field={field} data-dir="1" aria-label={`More ${label.toLowerCase()} (${unit}) for ${e.name}`}>+</button>
                  </div>
                )
              })}
            </div>
          </li>
        ))}
      </ol>
    )
  }
}
