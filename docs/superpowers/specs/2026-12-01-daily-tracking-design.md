# Daily tracking — planner persistence, training, imperial units, routine + meal libraries

**Date:** 2026-12-01
**Status:** design; delivered as four PRs (below), each independently shippable.
**Why:** Steve wants to log every day on hynding.org: a planned workout, hydration, planned
meals, nutrition, expenses/income, body weight and activities. Finance, Nutrition and the
Journal weight measurement already work. The rest does not:

- **The Planner does not persist.** `plans` is not in `BACKED`, so `makeRepositories` gives it
  `emptyRepo()`: tasks/appointments live in memory and vanish on reload. No Strapi/PHP type exists.
- **No screen logs an activity.** `activitySessions` is backed end to end, but only Insights reads it.
- **`PlannedMeal` has no UI**, and no plan kind describes a workout.
- **Units are metric-only on entry.** `profile.units` exists (and `formatWeight`/`formatHeight`
  honour it) but every form takes kg/ml/g, and there is no hydration metric.

## Principles

- Storage stays SI (kg, ml, g, km, seconds). Imperial is display + entry only, converted at the
  form/format edge from `profile.units` — never stored.
- Libraries are **catalog** collections (creator + public-or-mine), like `activities`:
  admins/creators author public entries in the CMS (Strapi admin or the app); users get the
  public library plus their own private copies. Plans keep a **snapshot** of what was picked, so
  editing a library entry never rewrites history (the `ActivitySession.slug` rule).
- Plans complete into entries: a done planned workout logs `ActivitySession`s; a done planned
  meal logs a `Consumption` (`Plan.complete(on, entryId)` already records `fulfilledBy`).

## PR 1 — Planner on the server + Training screen

**Backend.** New personal content-type `plan` (`/api/plans`), one flat row for every plan kind:
`recordId, kind (enum task|appointment|planned-meal — PR 3 adds planned-workout with its reviver), title, due (string
YYYY-MM-DD), status (enum open|done|canceled), completedOn, fulfilledBy (json), projectId,
cadence (json), possessionId, startsAt (datetime), durationMinutes (integer), consumableId,
servings (float), details (json), owner`. Kind-specific fields are nullable columns so
`strapiRowToShape` hands `revivePlan` the exact `toJSON` shape; `details` holds the structured
payloads PR 3/4 add (exercises, meal items) without another migration. Controller = the
measurement pattern (owner-scoped, PUT upserts by recordId, stripNulls). Added to `/bootstrap`
in both backends, camis import + overlay maps.

**Client.** `plans` joins `BACKED`; `planner.hydrate(lists.plans)` from the bootstrap payload.
New `activities` store (catalog, like consumables) replacing the bare `activities` list in
`createDataState`.

**Screen `/training` ("Training", nav between Nutrition and Finance).** Day nav; an
`oyl-activity-form` (activity picker from the catalog with "New activity…" inline create, minutes,
optional distance, optional note, when); the day's sessions newest first with delete. Session
quantities use units `minutes` and `km` (entry converts from miles when imperial — PR 2 wires it).

## PR 2 — Imperial display and entry + hydration

- `all-of-oyl/src/format/units.ts`: one conversion table (kg↔lb, ml↔fl oz, g↔oz, km↔mi, cm↔in)
  with `toDisplay(value, dimension, units)` / `fromEntry(value, dimension, units)` and labels.
- Forms take a `units` prop and label/convert their fields: Journal measurement (weight in lb),
  Nutrition (serving grams → oz where the field is mass), Training (distance mi, load lb),
  Profile already does height/weight.
- Displays: journal rows, meal rows, nutrition tiles (no change — kcal/g macros stay), training rows.
- Hydration: Nutrition already totals `waterMl` in a tile, so an `oyl-water-log` quick-add
  (+250 / +500 ml, or +8 / +16 fl oz, plus a custom amount) logs a water-only "Water"
  Consumption. No new metric.
- **The profile must persist for any of this to stick.** `users` had no backend (the profile —
  and its units/timezone — was in-session only). It is backed by an owner-scoped `profile`
  content-type at `/profiles` (Strapi's `/users` belongs to users-permissions; camis'
  `generate-roles` maps the path back to the `users` KINDS key). **One profile per owner**, in
  both backends: a write under an unknown recordId lands on the owner's existing row. The
  profile rides `/bootstrap` (boot stays one request): boot builds from a local snapshot
  (`oyl/profile`, cleared on sign-out), adopts the server copy, and reloads once if its tz or
  units differ. A tz/units save reloads only after the outbox drains; otherwise it says the
  change applies once it syncs.

## PR 3 — Workout routine library + planned workouts

**Domain.** `WorkoutRoutine` (catalog): `name, slug, category (strength | cardio | mobility |
hiit | other), description?, exercises: Exercise[]`. `Exercise` (plain data,
`fitness/exercise.ts`): `name, sets, target: { kind: 'reps' | 'seconds' | 'distance', amount }`
(distance in km), `load?` (kg), `restSeconds?`, `progression?: { field: 'amount' | 'load', step }`.
`adjustExercise` / `progressExercise` clamp at floors; `estimateMinutes` (3 s/rep, 6 min/km,
plus rest between sets). `PlannedWorkout extends Plan` (`kind: 'planned-workout'`, `due` day,
`routineId?`, `exercises` snapshot) — its payload rides the plan row's `details` json.
`workoutSession()` turns a done workout into one ActivitySession.

**Backend.** Catalog content-type `workout-routine` (`exercises` json, `visibility` default
private, `creator`). Only admins (`OYL_ADMIN_EMAILS`) store `public` rows — anyone else's
routine is forced private — and any admin may update a public row (the library is
admin-managed). Both backends (Strapi controller; PHP overlay `WorkoutRoutineApiController`).
The plan `kind` enum gains `planned-workout`. Catalog `remove()` now enqueues a delete (the
server honours it for the creator only), so people can delete their own routines.

**Starter library.** `starterRoutines()` (11 routines: full-body, push/pull/legs, 5×5,
7-minute HIIT, couch-to-5K week 1, easy run, bodyweight basics, core, mobility flow) with
fixed ids, published from Status → "Publish starter workout library" (admin; idempotent).
CMS editing of public entries: Strapi admin, or edit the data and re-publish.

**UX (Training screen).** "Planned workouts" for the shown day (exercise lines in the
person's units; Mark done logs a session under a private "Workout" activity and completes the
plan with its id; delete). "Plan a workout" (`oyl-workout-planner`): routine picker (library,
then "(mine)"), title, `oyl-workout-editor` with − / + steppers for sets, reps/seconds/distance,
load and rest (load ±2.5 kg or ±5 lb on the lb grid, distance ±0.5 km or ±0.25 mi; stored
SI), "Apply progression", "Reset", "Add to <day>", and "Save as my routine" / delete mine.
Planned workouts also appear in the Planner agenda.

## PR 4 — Meal plan library + planned meals

**Domain.** `MealTemplate` (catalog, `nutrition/meal-template.ts`): `name, slug, mealType
(breakfast | lunch | dinner | snack), items: MealItem[], notes?` where `MealItem` is
`{ consumableId, servings }` (`nutrition/meal-item.ts`; `stepServings` moves ±½, floor ½).
`PlannedMeal` gains `items` (always set; the first item is also the row's `consumableId` /
`servings`), `mealType?` and `templateId?` — they ride the plan row's `details` json only when
the meal has several foods, a slot or a template, so a simple planned meal stays column-only.
`groceryList` sums every item. `mealNutrients(items, lookup)` totals a plate (counting unknown
foods); `mealConsumptions(items, lookup, at)` builds the Consumptions for "Ate this".
Names and slugs of routines and meal templates are capped at `NAME_MAX` (120); planned titles
are cut to it in the planners.

**Backend.** Catalog content-type `meal-template` (`items` json, `mealType` enum, `notes` text,
`visibility` default private, `creator`), same rules as `workout-routine` on both backends
(PHP overlay `MealTemplateApiController`): admins publish/update public rows, everyone else's
rows are private, a non-creator PUT/DELETE answers 404 (never 403, which signs the client out),
an omitted `notes` is cleared.

**Starter library.** `starterConsumables()` (24 whole foods, per household serving, rounded
from USDA FDC) and `starterMealTemplates()` (14 meals across all four slots) with fixed ids.
Status → "Publish starter workout & meal libraries" publishes routines, the foods that aren't
in the catalog yet (a consumable can only be changed by its creator, so re-sending another
admin's row would be refused), and the meal templates.

**UX (Nutrition screen).** "Planned meals" for the shown day, by slot: food lines
("1½ × Rolled oats (½ cup dry)"), calories, and "Planned N kcal · logged M kcal"; "Ate this"
logs one Consumption per food (now on today, noon of that day in the profile's timezone
otherwise) and completes the plan with the first; delete. "Plan a meal" (`oyl-meal-planner`):
meal slot, "Start from" (the slot's library meals, then "(mine)", then "Build my own"), title,
`oyl-meal-items-editor` (− / + servings in ½ steps, "Swap…" and "Add food…" pickers over the
catalog, remove), live plate totals, Reset, "Add to <day>", and "Save as my meal" / delete
mine. Planned meals also appear in the Planner agenda.

**Sync.** Catalog lists (fan-out `CatalogClient.list` and `decodeBootstrap`) keep writes still
queued in the outbox, so a refresh before the drain doesn't hide a just-saved meal or routine;
a PUT answered 404 settles instead of blocking the outbox.

## Deploy note (every PR with a schema change)

Before merging to `master`, sync the Strapi schema against the production DB (see
`apps/camis-php-oyl/CLAUDE.md` → Deploy), or the api upload runs on the old schema.

## Testing

Each PR: all-of-oyl unit tests for new domain/format code, Strapi owner-scoping/catalog tests
for new types, stencil spec tests per component, and an e2e spec per new screen/flow (both
backends where the type is new).
