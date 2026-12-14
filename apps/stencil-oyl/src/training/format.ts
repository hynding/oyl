import type { ActivitySession, Quantity, Units } from '@oyl/all-of-oyl'
import { formatAmount, formatClockTime } from '@oyl/all-of-oyl/format'

/** The units the activity form captures, in display order (unit slug, row suffix). */
export const SESSION_UNITS: ReadonlyArray<readonly [string, string]> = [
  ['minutes', 'min'],
  ['km', 'km'],
]

/** "push_ups" → "Push ups": a readable fallback when the catalog entry is gone. */
export function unslug(slug: string): string {
  const words = slug.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The row title: the activity's catalog name, else its snapshotted slug made readable. */
export function sessionLabel(s: ActivitySession, namesById: ReadonlyMap<string, string>): string {
  return namesById.get(s.activityId) ?? unslug(s.slug)
}

const trim = (n: number) => String(Math.round(n * 100) / 100)

/** "32 min · 5.25 km" (or "3.26 mi" when imperial): known units in SESSION_UNITS order, then others as "n unit". */
export function sessionValue(s: ActivitySession, units?: Units): string {
  const show = (q: Quantity, suffix: string) => (q.unit === 'km' ? formatAmount(q.amount, 'distance', units) : `${trim(q.amount)} ${suffix}`)
  const known = SESSION_UNITS.flatMap(([unit, suffix]) => s.quantities.filter((q) => q.unit === unit).map((q) => show(q, suffix)))
  const others = s.quantities.filter((q: Quantity) => !SESSION_UNITS.some(([u]) => u === q.unit)).map((q) => `${trim(q.amount)} ${q.unit}`)
  return [...known, ...others].join(' · ')
}

/** Supporting lines: the note (when any), then the clock time. */
export function sessionLines(s: ActivitySession): string[] {
  return [...(s.note ? [s.note] : []), formatClockTime(s.occurredAt)]
}

const weeksText = (n: number) => `${n} week${n === 1 ? '' : 's'}`

/**
 * What a Repeat did, in one line: "Added 6 workouts · 1 week already planned, left as is",
 * "Nothing to add: those weeks are already planned", or the failure.
 */
export function repeatMessage(r: { added: number; total: number; plannedWeeks: number; pastWeeks: number; error?: string }): string {
  if (r.error !== undefined) {
    return r.added === 0
      ? `Saving failed (${r.error}). Nothing was added; try again.`
      : `Added ${r.added} of ${r.total}, then saving failed (${r.error}). A week that got some copies now counts as planned: add its rest by hand.`
  }
  const skipped = [
    r.plannedWeeks > 0 ? `${weeksText(r.plannedWeeks)} already planned, left as is` : '',
    r.pastWeeks > 0 ? `${weeksText(r.pastWeeks)} already past` : '',
  ].filter(Boolean)
  if (r.added === 0) return skipped.length > 0 ? `Nothing to add: ${skipped.join(', ')}` : 'Nothing to add'
  return [`Added ${r.added} workout${r.added === 1 ? '' : 's'}`, ...skipped].join(' · ')
}
