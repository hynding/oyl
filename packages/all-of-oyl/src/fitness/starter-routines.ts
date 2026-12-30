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
  ...snacks(),
]

/**
 * "Exercise snacks": one short move (two sets taken close to fatigue, 2–5 minutes) to drop
 * into a gap in the day. The target is the low end of the usual range with a +1 rep / +5 s
 * progression to climb it; no load is set, so the person adds their own weight with the stepper.
 */
function snacks(): Spec[] {
  const snack = (name: string, slug: string, description: string, exercises: Exercise[], category: RoutineCategory = 'strength') =>
    ({ name: `Snack: ${name}`, slug: `snack_${slug}`, category, description, exercises })
  const r = (name: string, amount: number, cue: string, extra: Partial<Exercise> = {}) => reps(name, 2, amount, { restSeconds: 45, cue, ...extra })
  const h = (name: string, seconds: number, cue: string, extra: Partial<Exercise> = {}) => held(name, 2, seconds, { restSeconds: 30, cue, ...extra })
  const list = [
    snack('Prone Y-T-W raises', 'prone_ytw_raises', 'Upper back and posture. 8–10 of each shape.',
      [r('Prone Y-T-W raises', 8, 'Face down, chest slightly up; raise the arms into a Y, then a T, then a W, squeezing the shoulder blades for 2 s each rep.')]),
    snack('Doorframe or table rows', 'table_rows', 'Upper back. 8–12 reps.',
      [r('Doorframe or table rows', 8, 'Grip a sturdy doorframe or the edge of a solid table and pull your chest to your hands, body rigid.')]),
    snack('Bent-over rows', 'bent_over_rows', 'Upper back and biceps, with dumbbells or a band. 10–12 reps.',
      [r('Bent-over rows', 10, 'Hinge at the hips with a flat back; pull the weights or band toward your ribs.')]),
    snack('Pike push-ups', 'pike_push_ups', 'Shoulders. 6–10 reps.',
      [r('Pike push-ups', 6, 'Hips high in a V; bend the elbows to lower the crown of your head toward the floor, then press back up.')]),
    snack('Lateral raises', 'lateral_raises', 'Shoulders, with light dumbbells, a band or water bottles. 12–15 reps.',
      [r('Lateral raises', 12, 'Raise the arms out to the sides until level with the floor; lower slowly.')]),
    snack('Overhead press', 'overhead_press', 'Shoulders, with dumbbells or a band. 10–12 reps.',
      [r('Overhead press', 10, 'Press straight overhead without arching the lower back.')]),
    snack('Chair or couch dips', 'chair_dips', 'Triceps. 8–12 reps.',
      [r('Chair or couch dips', 8, 'Hands beside your hips on a sturdy edge; bend the elbows straight back to lower, then press up.')]),
    snack('Overhead triceps extensions', 'overhead_triceps_extensions', 'Triceps, with one dumbbell or a band. 10–12 reps.',
      [r('Overhead triceps extensions', 10, 'Weight overhead in both hands; lower it behind your head with the elbows pointing forward.')]),
    snack('Biceps curls', 'biceps_curls', 'Biceps, with dumbbells or a band. 10–12 reps.',
      [r('Biceps curls', 10, 'Palms up; curl without swinging and lower slowly.')]),
    snack('Hammer curls', 'hammer_curls', 'Biceps and forearms. 10–12 reps.',
      [r('Hammer curls', 10, 'Palms facing in; curl without swinging and lower slowly.')]),
    snack('Forearm plank', 'forearm_plank', 'Deep core. Hold 30–60 s.',
      [h('Forearm plank', 30, 'A straight line from head to heels; brace the abs and glutes.')]),
    snack('Side planks', 'side_planks', 'Obliques and waist. Hold 20–30 s per side.',
      [h('Side plank', 20, 'Hips lifted, body in one line; hold, then switch sides.', { perSide: true })]),
    snack('Dead bugs', 'dead_bugs', 'Deep core. 8–10 per side.',
      [r('Dead bugs', 8, 'On your back, arms up, knees at 90°; lower the opposite arm and leg without the low back lifting.', { perSide: true })]),
    snack('Bird-dogs', 'bird_dogs', 'Core and posture. 8 per side.',
      [r('Bird-dogs', 8, 'From hands and knees, reach one arm forward and the opposite leg back; pause 2 s, then switch.', { perSide: true })], 'mobility'),
    snack('Light press and curls', 'light_press_and_curls', 'A gentle upper-body reset. 10 reps each.', [
      r('Overhead press (light)', 10, 'Light weight; press straight overhead without arching.'),
      r('Biceps curls (light)', 10, 'Light weight; curl and lower slowly.'),
    ]),
  ]
  return list.map((spec, i) => ({ n: 12 + i, ...spec }))
}

const starterId = (n: number) => Id.of(`5a17e000-0000-4000-8000-${String(n).padStart(12, '0')}`)

/** The starter library as public routines (visibility rides the tolerant `extra`). */
export function starterRoutines(): WorkoutRoutine[] {
  return SPECS.map(({ n, ...props }) => new WorkoutRoutine({ id: starterId(n), ...props }, { visibility: 'public' }))
}
