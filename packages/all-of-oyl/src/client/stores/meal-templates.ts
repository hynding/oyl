import type { Id, Repository, MealTemplate } from '../../index.js'
import { signal } from '../reactive/signal.js'

type TemplatesRepo = Repository<MealTemplate>

/**
 * Reactive wrapper over the meal-template catalog: the shared library (public) plus the
 * person's own private copies. Writes are persist-first through the outbox; the server keeps
 * library entries admin-only and lets a person change or remove only their own templates.
 */
export function createMealTemplatesStore(repo: TemplatesRepo) {
  let templates: MealTemplate[] = []
  let n = 0
  const revision = signal(0)
  const byName = (a: MealTemplate, b: MealTemplate) => a.name.localeCompare(b.name)
  const bump = () => revision.set((n += 1))

  /** Bootstrap-payload lists skip the repo read. */
  async function hydrate(preloaded?: readonly MealTemplate[]) {
    templates = [...(preloaded ?? (await repo.list()))].sort(byName)
    bump()
  }

  return {
    revision,
    hydrate,
    /** Create or replace (by id). */
    async save(t: MealTemplate) {
      // A replacement built from scratch carries no storage meta; keep the stored revision.
      const prev = templates.find((x) => x.id === t.id)
      if (prev?.meta && !t.meta) t.meta = prev.meta
      const saved = await repo.save(t)
      templates = [...templates.filter((x) => x.id !== saved.id), saved].sort(byName)
      bump()
      return saved
    },
    async remove(id: Id) {
      await repo.delete(id)
      templates = templates.filter((t) => t.id !== id)
      bump()
    },
    all(): readonly MealTemplate[] {
      revision.get()
      return [...templates]
    },
    byId(id: Id): MealTemplate | undefined {
      revision.get()
      return templates.find((t) => t.id === id)
    },
  }
}
