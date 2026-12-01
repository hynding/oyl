import { describe, expect, it } from 'vitest'
import { Id, InMemoryRepository, MealTemplate } from '../../index.js'
import { effect } from '../reactive/effect.js'
import { createMealTemplatesStore } from './meal-templates.js'

const items = [{ consumableId: Id.of('00000000-0000-4000-8000-000000000031'), servings: 1 }]
const routine = (name: string) => new MealTemplate({ name, slug: name.toLowerCase().replace(/\W+/g, '_'), mealType: 'lunch', items })

describe('createMealTemplatesStore', () => {
  it('hydrates sorted by name, from a preloaded list or the repo', async () => {
    const repo = new InMemoryRepository<MealTemplate>()
    await repo.save(routine('Zeta'))
    const store = createMealTemplatesStore(repo)
    await store.hydrate()
    expect(store.all().map((r) => r.name)).toEqual(['Zeta'])
    await store.hydrate([routine('B'), routine('A')])
    expect(store.all().map((r) => r.name)).toEqual(['A', 'B'])
  })

  it('save() adds or replaces by id, remove() drops it, and readers re-run', async () => {
    const store = createMealTemplatesStore(new InMemoryRepository<MealTemplate>())
    await store.hydrate([])
    let runs = 0
    effect(() => { store.all(); runs += 1 })
    const r = routine('Mine')
    await store.save(r)
    const renamed = new MealTemplate({ id: r.id, name: 'Mine v2', slug: 'mine_v2', mealType: 'dinner', items: r.items })
    await store.save(renamed)
    expect(store.all().map((x) => x.name)).toEqual(['Mine v2'])
    expect(store.byId(r.id)?.name).toBe('Mine v2')
    await store.remove(r.id)
    expect(store.all()).toEqual([])
    expect(runs).toBeGreaterThanOrEqual(4)
  })
})
