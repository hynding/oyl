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
  Routine `category` stays in its enum (snacks are `strength` / `mobility`).
- Loads stay unset in the library: the person adds weight with the stepper (load − / + works
  from "none").

## Domain (`@oyl/all-of-oyl`)

- `Exercise` gains `cue?: string` (trimmed, cut to 200 chars on read rather than refused, empty
  dropped) and `perSide?: true`.
  `exerciseTarget` reads "8 reps per side" / "20 s per side".
- `PlannedWorkout` gains `slot?: WorkoutSlot` (`'morning' | 'midday' | 'evening'`), stored in
  `details.slot`; an unknown slot (a newer build's) reads as "any time" so one row never fails the boot. `compareWorkouts` orders a day's plans by slot
  (morning, midday, evening, then unslotted) and keeps the rest stable.
- `repeatWeek(source, existing, weeks)` (`plan/repeat-week.ts`): copies each source planned
  workout `7·k` days later for `k = 1…weeks` as a fresh open plan (same title, slot, routineId,
  exercises). A copy is skipped when `existing` already has a planned workout on that day with
  the same slot and title, **canceled ones included** (a copy the person canceled never comes
  back), so repeating twice does nothing new. Matches are counted, so a snack planned twice in
  one slot repeats twice. Source = the non-canceled planned workouts of the shown Monday–Sunday week.
- With `notBefore` (today) no copy lands in the past (it would only be overdue).
- Tolerant reads keep what they don't know: unknown keys inside `details` and inside each
  exercise (a newer build's slot or field) ride through a save untouched.
- The client planner store owns the rules both screens use: `discard(id)` (the delete a person
  sees: an open planned workout is canceled, anything else deleted) and
  `repeatWorkoutsWeek(day, weeks, today)` (gathers the week and later weeks, adds the copies,
  never throws, returns `{ added, total, error? }`).
- `Planner.agendaFor` lists planned workouts by slot; `estimateMinutes` counts a per-side
  target twice.

## UI (Training)

- Planned workouts sort by slot; the row label is "Morning · Prone Y-T-W raises".
- `oyl-workout-planner` gains a "Time of day" select (Any time / Morning / Midday / Evening).
- `oyl-workout-editor` shows an exercise's cue under its name.
- A "Repeat this week" control, shown on any day of a week that has planned workouts: weeks
  (1–12, default 4) and a button "Repeat N weeks" that adds the copies and announces how many
  were added. One run at a time (disabled while saving); a failed save reports "Added k of n"
  and a retry adds only what's missing.
- Planner rows label planned workouts the same way ("Midday · Snack: Rows").
- Removing an **open** planned workout, on Training or the Planner (Overdue included), goes
  through `discard` and cancels it; canceled planned workouts are hidden on both screens (also
  ones canceled before this change), and a planned-workout row has no separate Cancel, so the
  tombstone looks like a delete and Repeat never plans it again. A done one is deleted.

## Deploy note

A tab still running the previous build drops `slot`, `cue` and `perSide` if it re-saves a
record (its reader keeps only the keys it knows inside `details` and exercises). Reload open
tabs after the deploy. vanilla-oyl is not deployed.

## Starter library: "Exercise snacks"

Fifteen short routines (one exercise each, except "Light press and curls" with two), slugs `snack_*`, category `strength` (Bird-dogs `mobility`), named "Snack: <exercise>", appended to
`starterRoutines()` with fixed ids (12–26), published by the existing Status button: prone
Y-T-W raises, doorframe/table rows, bent-over rows, pike push-ups, lateral raises, overhead
press, chair dips, overhead triceps extension, biceps curls, hammer curls, forearm plank, side
plank, dead bugs, bird-dogs, and light press + curls. Two sets, the low end of each rep range,
a `+1` rep (or `+5 s`) progression, a cue, no load.

## Seeding the person's week

After deploy and a re-publish from Status: plan Monday–Sunday once (Morning + Midday, Evening
empty), then "Repeat 4 weeks". Personal plans are private by construction (plans are owner-scoped).

## Testing

all-of-oyl unit tests (exercise cue/perSide, slot round-trip and ordering, repeatWeek), the
starter test, stencil specs for the editor cue, planner slot and Training repeat, and the
Training e2e spec extended for slot + repeat.
