import { Planner, repeatWeek, weekOf } from '../../index.js'
import type { Plan, PlannedWorkout, Task, Id, DayKey, Repository } from '../../index.js'
import { signal } from '../reactive/signal.js'

type PlansRepo = Repository<Plan>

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
     * The "delete" a person sees. An open planned workout is canceled instead — canceled planned
     * workouts are hidden on every screen, and the tombstone keeps `repeatWorkoutsWeek` from
     * planning it again. Anything else (a done workout included) is deleted.
     */
    async discard(id: Id) {
      const plan = planner.get(id)
      if (plan?.kind === 'planned-workout' && plan.status === 'open') return this.cancel(id)
      return this.remove(id)
    },

    /**
     * Repeat the Monday–Sunday week holding `day` for `weeks` more weeks (see `repeatWeek`):
     * copies already there, canceled ones included, are skipped, and none is dated before
     * `today`. Never throws: a failed save stops the run and is reported with how many were
     * added, so a retry adds only what's missing.
     */
    async repeatWorkoutsWeek(day: DayKey, weeks: number, today: DayKey): Promise<{ added: number; total: number; error?: string }> {
      const { start } = weekOf(day)
      const workouts = planner.all().filter((p): p is PlannedWorkout => p.kind === 'planned-workout' && p.due !== undefined)
      const inDays = (from: DayKey, days: number) => workouts.filter((w) => w.day.compare(from) >= 0 && w.day.compare(from.addDays(days - 1)) <= 0)
      const source = inDays(start, 7).filter((w) => w.status !== 'canceled')
      const copies = repeatWeek(source, inDays(start.addDays(7), 7 * weeks), weeks, today)
      let added = 0
      try {
        for (const copy of copies) { await this.add(copy); added++ }
        return { added, total: copies.length }
      } catch (err) {
        return { added, total: copies.length, error: err instanceof Error ? err.message : String(err) }
      }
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
