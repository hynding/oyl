import type { Activity, Repository } from '../../index.js'
import { signal } from '../reactive/signal.js'

type ActivitiesRepo = Repository<Activity>

/**
 * App-level reactive wrapper over the activities catalog (public-or-mine). Add is
 * persist-first (catalog writes flow through the outbox); there is no remove — catalog
 * entries are creator-managed, like consumables.
 */
export function createActivitiesStore(activitiesRepo: ActivitiesRepo) {
  let activities: Activity[] = []
  let n = 0
  const revision = signal(0)
  const byName = (a: Activity, b: Activity) => a.name.localeCompare(b.name)

  /** Bootstrap-payload lists skip the repo read. */
  async function hydrate(preloaded?: readonly Activity[]) {
    activities = [...(preloaded ?? (await activitiesRepo.list()))].sort(byName)
    revision.set((n += 1))
  }

  return {
    revision,
    hydrate,
    async add(a: Activity) {
      const saved = await activitiesRepo.save(a)
      activities = [...activities, saved].sort(byName)
      revision.set((n += 1))
      return saved
    },
    all(): readonly Activity[] {
      revision.get()
      return [...activities]
    },
    bySlug(slug: string): Activity | undefined {
      revision.get()
      return activities.find((a) => a.slug === slug)
    },
  }
}
