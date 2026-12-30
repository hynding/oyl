# Exercise snacks: time slots, weekly repeat, cues, snack library

**Date:** 2026-12-14
**Status:** design; one PR, no schema change.
**Why:** Steve follows a weekly plan of short "exercise snacks" (one exercise, 2–5 minutes,
2 sets near fatigue) at fixed times of day: Morning and Midday, and later maybe Evening. The
Training screen from `2026-12-01-daily-tracking-design.md` can plan a workout per day, but:

- a planned workout has a day and no time of day, so two snacks on one day look alike;
- nothing repeats, so a weekly schedule is ~14 hand-made plans a week;
- an exercise has only a name, with no how-to cue and no "per side".

## Principles

- **No schema change.** Every new field rides JSON that already exists: `Exercise` lives in
  `workout_routines.exercises` and in the plan row's `details`; the slot rides `details` too.
  Routine `category` stays in its enum.
- **Tolerant reads, lossless writes.** One odd stored row must never fail the bootstrap decode,
  and this build must not erase what a newer one stored: an unknown slot reads as "any time"
  but is written back; unknown keys inside `details` and inside each exercise ride through a
  save (and through Repeat's copies). Known fields with values this build can't use are
  normalized, not kept: a non-string cue / non-`true` perSide is dropped, a long cue is cut by
  code point.
- Loads stay unset in the library: the person adds weight with the stepper (load − / + works
  from "none").

## Domain (`@oyl/all-of-oyl`)

- `Exercise` gains `cue?: string` (≤ 200 chars) and `perSide?: true`. `exerciseTarget` reads
  "8 reps per side"; `estimateMinutes` counts a per-side target twice.
- `PlannedWorkout` gains `slot?: WorkoutSlot` (`'morning' | 'midday' | 'evening'`) in
  `details.slot`, and `copyTo(day)`. `compareWorkouts` orders a day by slot (morning, midday,
  evening, then any time); `Planner.agendaFor` lists planned workouts that way.
- `repeatWeek(source, existing, weeks, notBefore?)` (`plan/repeat-week.ts`) copies a
  Monday–Sunday week into each of the next `weeks` weeks **that has no planned workout yet**
  (open or done; canceled ones are hidden, so they don't count). Whole-week granularity keeps it predictable and needs no
  bookkeeping: whatever the person removed or changed in an already-planned week stays as they
  left it, and repeating twice adds nothing. Canceled sources aren't copied; no copy lands
  before `notBefore` (today). Returns `{ copies, plannedWeeks, pastWeeks }`.
- Client planner store: `repeatWorkoutsWeek(day, weeks, today)` gathers the weeks and saves the
  copies one by one (the server repo's `saveMany` is a loop of queued writes, not atomic),
  stopping at a failure and counting what was saved, with one notification at the end. It
  never throws: `{ added, total, plannedWeeks, pastWeeks, error? }`.
- "Planned" means an open or done workout: canceled ones are hidden on Training, so a week
  holding only canceled workouts counts as empty. A week whose copy days have all gone counts
  as past.

## UI

- Training: planned workouts sort by slot; row label "Morning · Prone Y-T-W raises" (the remove
  label too). A "Repeat this week's workouts for [1–12] weeks" select and a "Repeat N weeks"
  button, shown on any day of a week that has planned workouts; one run at a time; the result
  ("Added 6 workouts · 1 week already planned, left as is") shows only under the week it copied.
- `oyl-workout-planner`: a "Time of day" select (Any time / Morning / Midday / Evening).
- `oyl-workout-editor`: the exercise's cue under its name.
- Planner rows label planned workouts the same way ("Midday · Snack: Rows").

## Starter library: "Exercise snacks"

Fifteen short routines (one exercise each, except "Light press and curls" with two), slugs
`snack_*`, named "Snack: <exercise>", category `strength` (Bird-dogs `mobility`), appended to
`starterRoutines()` with fixed ids (12–26) and published by the existing Status button: prone
Y-T-W raises, doorframe/table rows, bent-over rows, pike push-ups, lateral raises, overhead
press, chair dips, overhead triceps extension, biceps curls, hammer curls, forearm plank, side
planks, dead bugs, bird-dogs, light press + curls. Two sets, the low end of each rep range, a
`+1` rep (or `+5 s`) progression, a cue, no load.

## Seeding the person's week

After deploy and a re-publish from Status: plan Monday–Sunday once (Morning + Midday, Evening
empty), then "Repeat 4 weeks". Personal plans are private by construction (plans are owner-scoped).

## Deploy note

A tab still running the previous build drops `slot`, `cue` and `perSide` if it re-saves a
record (its reader keeps only the keys it knows). Reload open tabs after the deploy.
vanilla-oyl is not deployed.

## Testing

all-of-oyl unit tests (exercise extras, slot round-trip and ordering, `repeatWeek`, the store's
`repeatWorkoutsWeek`), the starter test, stencil specs for the editor cue, planner slot, plan
row label and Training Repeat, and `workouts.spec.ts` e2e (two snacks in two slots, Repeat,
reload, read back a week later).
