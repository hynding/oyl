import { Planner, repeatWeek, weekOf } from '../../index.js'
import type { Plan, PlannedWorkout, Task, Id, DayKey, Repository } from '../../index.js'
import { signal } from '../reactive/signal.js'

type PlansRepo = Repository<Plan>

/** What a Repeat did: copies added (of `total` attempted), weeks skipped as already planned or past. */
export interface RepeatWorkoutsResult {
  readonly added: number
  readonly total: number
  readonly plannedWeeks: number
  readonly pastWeeks: number
  readonly error?: string
}

/**
 * App-level reactive wrapper over the plans Repository + the domain Planner.
 * Creates/removes are persist-first surgical; mutations (complete/cancel) run the
 * domain op, persist the affected plan(s), then re-hydrate to resync meta/revision —
 * rolling back to the persisted state if a save fails. The domain Planner stays a
 * plain stateful aggregate.
 */
export function createPlannerStore(plansRepo: PlansRepo) {
  let planner = new Planner()
  let n = 0
  const revision = signal(0)

  /** Bootstrap-payload lists skip the repo read. */
  async function hydrate(preloaded?: readonly Plan[]) {
    const fresh = new Planner()
    // Server rows can repeat a recordId (a double-insert race); first row wins. Planner.add
    // throws on a duplicate id, and one bad row must not fail the whole boot refresh.
    for (const p of preloaded ?? (await plansRepo.list())) if (!fresh.get(p.id)) fresh.add(p)
    planner = fresh
    revision.set((n += 1))
  }

  return {
    revision,
    hydrate,

    /** Live Planner aggregate for read-only insights — touches revision. */
    peek(): Planner {
      revision.get()
      return planner
    },

    async add(plan: Plan) {
      const saved = await plansRepo.save(plan)
      planner.add(saved)
      revision.set((n += 1))
      return saved
    },

    /**
     * Complete a plan (optionally fulfilled by an entry — a logged session or meal);
     * recurring tasks respawn a successor (domain). The completed plan
     * and any successor are persisted ATOMICALLY via saveMany (both or neither). On a save
     * failure we re-hydrate (rollback to the persisted truth) and rethrow.
     */
    async complete(id: Id, on: DayKey, entryId?: Id): Promise<Task | undefined> {
      const successor = planner.complete(id, on, entryId)
      const completed = planner.get(id)
      const batch: Plan[] = []
      if (completed) batch.push(completed)
      if (successor) batch.push(successor)
      try {
        if (batch.length) await plansRepo.saveMany(batch)
      } catch (err) {
        await hydrate()
        throw err
      }
      // Online-first: the aggregate already holds the completed plan (+ successor);
      // a repo re-read would race the outbox flush (and wipe unbacked repos). Notify only.
      revision.set((n += 1))
      return successor
    },

    async cancel(id: Id) {
      const plan = planner.get(id)
      if (!plan) return
      plan.cancel()
      try {
        await plansRepo.save(plan)
      } catch (err) {
        await hydrate()
        throw err
      }
      revision.set((n += 1))
    },

    async remove(id: Id) {
      await plansRepo.delete(id)
      planner.remove(id)
      revision.set((n += 1))
    },

    /**
     * Repeat the Monday–Sunday week holding `day` into each of the next `weeks` weeks that has
     * nothing planned yet (see `repeatWeek`), never before `today`, with one notification at the
     * end. Never throws: a failed save stops the run and is reported in `error`, with `added`
     * counting the copies that were saved before it.
     */
    async repeatWorkoutsWeek(day: DayKey, weeks: number, today: DayKey): Promise<RepeatWorkoutsResult> {
      const { start } = weekOf(day)
      const end = start.addDays(7 * (weeks + 1) - 1)
      const workouts = planner.all().filter((p): p is PlannedWorkout =>
        p.kind === 'planned-workout' && p.due !== undefined && p.due.compare(start) >= 0 && p.due.compare(end) <= 0)
      const thisWeek = workouts.filter((w) => w.day.compare(start.addDays(6)) <= 0)
      const later = workouts.filter((w) => w.day.compare(start.addDays(6)) > 0)
      const { copies, plannedWeeks, pastWeeks } = repeatWeek(thisWeek, later, weeks, today)
      const result = { total: copies.length, plannedWeeks, pastWeeks }
      // One save per copy (the server repo's saveMany is a loop of queued writes, not atomic):
      // a failure stops the run and what was saved is kept and counted, never re-planned blind.
      let added = 0
      let error: string | undefined
      for (const copy of copies) {
        try {
          const p = await plansRepo.save(copy)
          added++
          // A refresh mid-run (another tab's write) may already have hydrated it — like hydrate, never add twice.
          if (!planner.get(p.id)) planner.add(p)
        } catch (err) { error = err instanceof Error ? err.message : String(err); break }
      }
      if (added > 0) revision.set((n += 1))
      return { added, ...result, ...(error !== undefined ? { error } : {}) }
    },

    agendaFor(day: DayKey): readonly Plan[] {
      revision.get()
      return planner.agendaFor(day)
    },

    overdue(day: DayKey): readonly Plan[] {
      revision.get()
      return planner.overdue(day)
    },

    canceledOn(day: DayKey): readonly Plan[] {
      revision.get()
      return planner.all().filter((p) => p.status === 'canceled' && p.due !== undefined && p.due.equals(day))
    },

    get(id: Id): Plan | undefined {
      revision.get()
      return planner.get(id)
    },
  }
}
