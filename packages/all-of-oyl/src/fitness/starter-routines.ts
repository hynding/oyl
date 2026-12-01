import { Id } from '../core/id.js'
import type { Exercise } from './exercise.js'
import { type RoutineCategory, WorkoutRoutine } from './workout-routine.js'

type Spec = { n: number; name: string; slug: string; category: RoutineCategory; description: string; exercises: Exercise[] }

const reps = (name: string, sets: number, amount: number, extra: Partial<Exercise> = {}): Exercise =>
  ({ name, sets, target: { kind: 'reps', amount }, progression: { field: 'amount', step: 1 }, ...extra })
const lifted = (name: string, sets: number, amount: number, kg: number, rest = 120): Exercise =>
  ({ name, sets, target: { kind: 'reps', amount }, load: kg, restSeconds: rest, progression: { field: 'load', step: 2.5 } })
const held = (name: string, sets: number, seconds: number, extra: Partial<Exercise> = {}): Exercise =>
  ({ name, sets, target: { kind: 'seconds', amount: seconds }, progression: { field: 'amount', step: 5 }, ...extra })

/**
 * The shared starter library: common routines a person can plan as-is or adjust. Loads are
 * conservative starting points in kg (SI); every exercise carries a progression step so
 * "Apply progression" has something to do. Fixed ids make publishing idempotent (an admin
 * re-publishing overwrites the same rows). Edit here and re-publish to change the library.
 */
const SPECS: Spec[] = [
  {
    n: 1, name: 'Full-body strength', slug: 'full_body_strength', category: 'strength',
    description: 'Three compound lifts and a plank. A good default two or three times a week.',
    exercises: [lifted('Back squat', 3, 8, 40, 90), reps('Push-ups', 3, 10, { restSeconds: 60 }), lifted('Bent-over row', 3, 10, 30, 90), held('Plank', 3, 30, { restSeconds: 45 })],
  },
  {
    n: 2, name: 'Push day', slug: 'push_day', category: 'strength',
    description: 'Chest, shoulders and triceps.',
    exercises: [lifted('Bench press', 4, 8, 40), lifted('Overhead press', 3, 8, 25), reps('Dips', 3, 8, { restSeconds: 90 }), lifted('Triceps pushdown', 3, 12, 15, 60)],
  },
  {
    n: 3, name: 'Pull day', slug: 'pull_day', category: 'strength',
    description: 'Back and biceps.',
    exercises: [lifted('Deadlift', 3, 5, 60, 180), reps('Pull-ups', 3, 6, { restSeconds: 120 }), lifted('Barbell row', 3, 8, 40), lifted('Biceps curl', 3, 12, 10, 60)],
  },
  {
    n: 4, name: 'Leg day', slug: 'leg_day', category: 'strength',
    description: 'Quads, hamstrings, glutes and calves.',
    exercises: [lifted('Back squat', 4, 8, 50), lifted('Romanian deadlift', 3, 10, 40), reps('Walking lunges', 3, 12, { restSeconds: 90 }), reps('Calf raises', 3, 15, { restSeconds: 60 })],
  },
  {
    n: 5, name: '5×5 strength A', slug: 'five_by_five_a', category: 'strength',
    description: 'Five sets of five on the big lifts, adding a little weight each session.',
    exercises: [lifted('Back squat', 5, 5, 20, 180), lifted('Bench press', 5, 5, 20, 180), lifted('Barbell row', 5, 5, 30, 180)],
  },
  {
    n: 6, name: '7-minute HIIT', slug: 'seven_minute_hiit', category: 'hiit',
    description: 'Twelve bodyweight moves, 30 seconds each with about 10 seconds between.',
    exercises: ['Jumping jacks', 'Wall sit', 'Push-ups', 'Crunches', 'Step-ups', 'Squats', 'Triceps dips', 'Plank', 'High knees', 'Lunges', 'Push-up and rotation', 'Side plank']
      .map((name) => held(name, 1, 30)),
  },
  {
    n: 7, name: 'Couch to 5K, week 1', slug: 'couch_to_5k_week_1', category: 'cardio',
    description: 'Warm up, then alternate 60 seconds of running with 90 seconds of walking.',
    exercises: [held('Brisk walk (warm-up)', 1, 300), held('Run', 8, 60, { restSeconds: 90 }), held('Walk (cool-down)', 1, 300)],
  },
  {
    n: 8, name: 'Easy run', slug: 'easy_run', category: 'cardio',
    description: 'A conversational-pace run. Add distance a little at a time.',
    exercises: [{ name: 'Run', sets: 1, target: { kind: 'distance', amount: 5 }, progression: { field: 'amount', step: 0.5 } }],
  },
  {
    n: 9, name: 'Bodyweight basics', slug: 'bodyweight_basics', category: 'strength',
    description: 'No equipment needed.',
    exercises: [reps('Squats', 3, 15, { restSeconds: 60 }), reps('Push-ups', 3, 10, { restSeconds: 60 }), reps('Glute bridges', 3, 15, { restSeconds: 60 }), held('Plank', 3, 30, { restSeconds: 45 }), held('Mountain climbers', 3, 30, { restSeconds: 45 })],
  },
  {
    n: 10, name: 'Core', slug: 'core', category: 'strength',
    description: 'Short core circuit.',
    exercises: [reps('Dead bugs', 3, 10, { restSeconds: 45 }), held('Side plank', 3, 30, { restSeconds: 30 }), reps('Bird dogs', 3, 10, { restSeconds: 45 }), held('Hollow hold', 3, 20, { restSeconds: 45 })],
  },
  {
    n: 11, name: 'Mobility flow', slug: 'mobility_flow', category: 'mobility',
    description: 'Ten minutes to loosen hips, back and shoulders.',
    exercises: [held('Cat-cow', 2, 60), held("World's greatest stretch", 2, 60), held('Hip flexor stretch', 2, 45), reps('Thoracic rotations', 2, 10), held("Child's pose", 1, 60)],
  },
]

const starterId = (n: number) => Id.of(`5a17e000-0000-4000-8000-${String(n).padStart(12, '0')}`)

/** The starter library as public routines (visibility rides the tolerant `extra`). */
export function starterRoutines(): WorkoutRoutine[] {
  return SPECS.map(({ n, ...props }) => new WorkoutRoutine({ id: starterId(n), ...props }, { visibility: 'public' }))
}
