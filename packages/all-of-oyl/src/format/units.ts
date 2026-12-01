import type { Units } from '../user/user.js'

/**
 * Display/entry unit conversion. Storage is always SI (kg, ml, km, g); imperial is a
 * presentation choice from `profile.units`, converted only at the form/format edge.
 */
export type Dimension = 'weight' | 'volume' | 'distance' | 'foodMass'

type Spec = { metric: string; imperial: string; perSi: number; decimals: { metric: number; imperial: number } }

const SPECS: Record<Dimension, Spec> = {
  weight: { metric: 'kg', imperial: 'lb', perSi: 2.2046226218, decimals: { metric: 1, imperial: 1 } },
  volume: { metric: 'ml', imperial: 'fl oz', perSi: 1 / 29.5735295625, decimals: { metric: 0, imperial: 1 } },
  distance: { metric: 'km', imperial: 'mi', perSi: 1 / 1.609344, decimals: { metric: 2, imperial: 2 } },
  foodMass: { metric: 'g', imperial: 'oz', perSi: 1 / 28.349523125, decimals: { metric: 0, imperial: 1 } },
}

const imperial = (units: Units | undefined) => units === 'imperial'

/** The unit a person sees and types for a dimension ("lb", "fl oz", …). */
export function unitLabel(dim: Dimension, units: Units | undefined): string {
  return imperial(units) ? SPECS[dim].imperial : SPECS[dim].metric
}

/** An SI value in the person's display unit (unrounded). */
export function toDisplay(si: number, dim: Dimension, units: Units | undefined): number {
  return imperial(units) ? si * SPECS[dim].perSi : si
}

/** A value typed in the person's display unit, back to SI for storage. */
export function fromEntry(value: number, dim: Dimension, units: Units | undefined): number {
  return imperial(units) ? value / SPECS[dim].perSi : value
}

/** Round to the dimension's display precision, trailing zeros trimmed. */
export function roundForDisplay(si: number, dim: Dimension, units: Units | undefined): number {
  const d = SPECS[dim].decimals[imperial(units) ? 'imperial' : 'metric']
  const f = 10 ** d
  return Math.round(toDisplay(si, dim, units) * f) / f
}

/** "180 lb", "750 ml", "3.11 mi". */
export function formatAmount(si: number, dim: Dimension, units: Units | undefined): string {
  return `${roundForDisplay(si, dim, units)} ${unitLabel(dim, units)}`
}
