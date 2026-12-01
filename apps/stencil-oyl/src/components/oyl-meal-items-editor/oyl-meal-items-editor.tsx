import { Component, Event, Prop, h, type EventEmitter } from '@stencil/core'
import { stepServings, type Consumable, type Id, type MealItem } from '@oyl/all-of-oyl'
import { formatServings } from '@oyl/all-of-oyl/format'

/**
 * The foods of a meal, each with − / + servings (½ steps, never below ½), a swap picker
 * over the consumables catalog and a remove button, plus an "Add food" picker. Purely
 * controlled: emits the new item list. Native controls with one delegated click handler
 * and one delegated change handler (rows carry data-index).
 */
@Component({ tag: 'oyl-meal-items-editor', styleUrl: 'oyl-meal-items-editor.css', shadow: true })
export class OylMealItemsEditor {
  @Prop() items: readonly MealItem[] = []
  @Prop() catalog: readonly Consumable[] = []

  /** detail = the item list after a change. */
  @Event() itemsChange!: EventEmitter<MealItem[]>

  private onClick = (ev: MouseEvent) => {
    const button = (ev.target as HTMLElement).closest('button[data-act]') as HTMLButtonElement | null
    if (!button || button.disabled) return
    const i = Number(button.dataset['index'])
    const current = this.items[i]
    if (!current) return
    const next = [...this.items]
    const act = button.dataset['act']
    if (act === 'more' || act === 'less') next[i] = { ...current, servings: stepServings(current.servings, act === 'more' ? 1 : -1) }
    else if (act === 'remove') next.splice(i, 1)
    else return
    this.itemsChange.emit(next)
  }

  private onChange = (ev: Event) => {
    const select = ev.target as HTMLSelectElement
    if (select.tagName !== 'SELECT' || select.value === '') return
    const id = select.value as Id
    if (select.dataset['act'] === 'swap') {
      const i = Number(select.dataset['index'])
      const current = this.items[i]
      if (!current) return
      const next = [...this.items]
      next[i] = { consumableId: id, servings: current.servings }
      this.itemsChange.emit(next)
    } else if (select.dataset['act'] === 'add') {
      select.value = ''
      this.itemsChange.emit([...this.items, { consumableId: id, servings: 1 }])
    }
  }

  render() {
    const byId = new Map(this.catalog.map((c) => [c.id as string, c]))
    return (
      <div class="editor" onClick={this.onClick} onChange={this.onChange}>
        <ol>
          {this.items.map((item, i) => {
            const food = byId.get(item.consumableId)
            const name = food?.name ?? 'Unknown food'
            const household = food?.facts.servingSize?.household
            return (
              <li data-role="item" key={`${i}:${item.consumableId}`}>
                <div class="food">
                  <span class="name">{name}</span>
                  {household && <span class="serving">serving: {household}</span>}
                </div>
                <div class="servings">
                  <button type="button" data-act="less" data-index={i} disabled={item.servings <= 0.5} aria-label={`Fewer servings of ${name}`}>−</button>
                  <output data-role="servings" aria-live="polite">{formatServings(item.servings)}</output>
                  <button type="button" data-act="more" data-index={i} aria-label={`More servings of ${name}`}>+</button>
                </div>
                <select data-act="swap" data-index={i} aria-label={`Swap ${name} for`}>
                  <option value="">Swap…</option>
                  {this.catalog.filter((c) => c.id !== item.consumableId).map((c) => <option value={c.id}>{c.name}</option>)}
                </select>
                <button type="button" class="remove" data-act="remove" data-index={i} disabled={this.items.length <= 1} aria-label={`Remove ${name}`}>×</button>
              </li>
            )
          })}
        </ol>
        <select data-act="add" aria-label="Add food">
          <option value="">Add food…</option>
          {this.catalog.map((c) => <option value={c.id}>{c.name}</option>)}
        </select>
      </div>
    )
  }
}
