# Plan: exercise snacks (time slots, weekly repeat, cues, snack library)

Spec: `docs/superpowers/specs/2026-12-14-exercise-snacks-design.md`. One PR, no schema change.

1. **Exercise cue + perSide** (`fitness/exercise.ts`): tests for round-trip, trimming, limits,
   survival through `adjustExercise`; `estimateMinutes` doubles per-side work. Format:
   `exerciseTarget` → "8 reps per side".
2. **Workout slot** (`plan/planned-workout.ts`): `slot` in `details`, an unknown slot reads as any time (one stored row never fails the boot; same for odd cue/perSide values),
   `compareWorkouts`; `Planner.agendaFor` sorts workouts by slot. Format: `slotLabel`, `workoutLabel`.
3. **repeatWeek / weekOf** (`plan/repeat-week.ts`): copies 7·k days later; counted matches on
   day + slot + title, canceled included.
4. **Snack library** (`fitness/starter-routines.ts`): 15 `snack_*` routines, ids 12–26, cues,
   no loads.
5. **Store** (`client/stores/planner.ts`): `discard` and `repeatWorkoutsWeek` — the rules
   live once, in all-of-oyl, not in the screens.
6. **UI**: `oyl-workout-planner` Time of day select; `oyl-workout-editor` cue line;
   `oyl-training` slot-ordered labels + Repeat control (week-scoped, single-flight, error
   status); `oyl-plan-row` workout label. Removing an open planned workout (Training or
   Planner) cancels it and the tombstone stays hidden, so Repeat never re-plans it. Spec tests per component.
7. **e2e** (`workouts.spec.ts`): plan two snacks in two slots, repeat a week, reload, read back
   a week later.
8. **Seed** (after deploy): Status → Publish starter libraries; plan Steve's Mon–Sun Morning +
   Midday snacks in the app; Repeat 4 weeks.
