import type { Id, Repository, WorkoutRoutine } from '../../index.js'
import { signal } from '../reactive/signal.js'

type RoutinesRepo = Repository<WorkoutRoutine>

/**
 * Reactive wrapper over the workout-routine catalog: the shared library (public) plus the
 * person's own private copies. Writes are persist-first through the outbox; the server keeps
 * library entries admin-only and lets a person change or remove only their own routines.
 */
export function createWorkoutRoutinesStore(repo: RoutinesRepo) {
  let routines: WorkoutRoutine[] = []
  let n = 0
  const revision = signal(0)
  const byName = (a: WorkoutRoutine, b: WorkoutRoutine) => a.name.localeCompare(b.name)
  const bump = () => revision.set((n += 1))

  /** Bootstrap-payload lists skip the repo read. */
  async function hydrate(preloaded?: readonly WorkoutRoutine[]) {
    routines = [...(preloaded ?? (await repo.list()))].sort(byName)
    bump()
  }

  return {
    revision,
    hydrate,
    /** Create or replace (by id). */
    async save(r: WorkoutRoutine) {
      // A replacement built from scratch carries no storage meta; keep the stored revision.
      const prev = routines.find((x) => x.id === r.id)
      if (prev?.meta && !r.meta) r.meta = prev.meta
      const saved = await repo.save(r)
      routines = [...routines.filter((x) => x.id !== saved.id), saved].sort(byName)
      bump()
      return saved
    },
    async remove(id: Id) {
      await repo.delete(id)
      routines = routines.filter((r) => r.id !== id)
      bump()
    },
    all(): readonly WorkoutRoutine[] {
      revision.get()
      return [...routines]
    },
    byId(id: Id): WorkoutRoutine | undefined {
      revision.get()
      return routines.find((r) => r.id === id)
    },
  }
}
