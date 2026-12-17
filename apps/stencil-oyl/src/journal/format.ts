import type { Units } from '@oyl/all-of-oyl'
import { formatAmount, type Dimension } from '@oyl/all-of-oyl/format'

/** Display unit for known measurement metric keys ('' when unknown). App display logic, as in vanilla. */
export function measurementUnit(metric: string): string {
  const units: Record<string, string> = {
    'body.weight_kg': 'kg',
    'sleep.hours': 'h',
    'screen.minutes': 'min',
  }
  return units[metric] ?? ''
}

/** Known metric keys offered by the composer, plus `custom` for a user-named `custom.*` key. */
export const METRICS = ['body.weight_kg', 'sleep.hours', 'mood.score', 'screen.minutes', 'custom'] as const

/** Vanilla's tag rule: lowercase words with single dashes. */
export const TAG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Split a tags field on whitespace/commas (empties dropped). */
export function parseTags(raw: string): string[] {
  return raw.split(/[\s,]+/).filter(Boolean)
}

/** The convertible dimension of a known metric key (weight is stored in kg), if any. */
export function metricDimension(metric: string): Dimension | undefined {
  return metric === 'body.weight_kg' ? 'weight' : undefined
}

const METRIC_LABELS: Record<string, string> = {
  'body.weight_kg': 'Weight',
  'sleep.hours': 'Sleep',
  'mood.score': 'Mood',
  'screen.minutes': 'Screen time',
  custom: 'Custom…',
}

/** A person's name for a metric key: "Weight", "Sleep"; a typed `custom.push_ups` reads "Push ups". */
export function metricLabel(metric: string): string {
  const known = METRIC_LABELS[metric]
  if (known !== undefined) return known
  const words = (metric.split('.').pop() ?? metric).replace(/_/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : metric
}

/** "Weight · 180 lb": convertible metrics in the person's units, others as stored. */
export function measurementText(metric: string, value: number, units: Units | undefined): string {
  const dim = metricDimension(metric)
  if (dim) return `${metricLabel(metric)} · ${formatAmount(value, dim, units)}`
  const unit = measurementUnit(metric)
  return `${metricLabel(metric)} · ${value}${unit ? ' ' + unit : ''}`
}
