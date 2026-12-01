import { describe, expect, it } from 'vitest'
import { formatAmount, fromEntry, toDisplay, unitLabel } from './units.js'

describe('units', () => {
  it('metric is the identity with SI labels', () => {
    expect(toDisplay(72.5, 'weight', 'metric')).toBe(72.5)
    expect(fromEntry(500, 'volume', 'metric')).toBe(500)
    expect(unitLabel('weight', 'metric')).toBe('kg')
    expect(unitLabel('volume', 'metric')).toBe('ml')
    expect(unitLabel('distance', 'metric')).toBe('km')
    expect(unitLabel('foodMass', 'metric')).toBe('g')
  })

  it('imperial converts each dimension both ways', () => {
    expect(toDisplay(1, 'weight', 'imperial')).toBeCloseTo(2.2046, 4)
    expect(fromEntry(180, 'weight', 'imperial')).toBeCloseTo(81.6466, 3)
    expect(toDisplay(473.176, 'volume', 'imperial')).toBeCloseTo(16, 3)
    expect(fromEntry(8, 'volume', 'imperial')).toBeCloseTo(236.588, 2)
    expect(fromEntry(3.1, 'distance', 'imperial')).toBeCloseTo(4.989, 3)
    expect(toDisplay(28.3495, 'foodMass', 'imperial')).toBeCloseTo(1, 4)
    expect(unitLabel('weight', 'imperial')).toBe('lb')
    expect(unitLabel('volume', 'imperial')).toBe('fl oz')
    expect(unitLabel('distance', 'imperial')).toBe('mi')
    expect(unitLabel('foodMass', 'imperial')).toBe('oz')
  })

  it('a round trip is stable to the display precision', () => {
    for (const v of [150, 182.4, 0.5]) expect(toDisplay(fromEntry(v, 'weight', 'imperial'), 'weight', 'imperial')).toBeCloseTo(v, 9)
  })

  it('formatAmount rounds to the dimension\'s precision and trims zeros', () => {
    expect(formatAmount(81.6466, 'weight', 'imperial')).toBe('180 lb')
    expect(formatAmount(82.25, 'weight', 'metric')).toBe('82.3 kg')
    expect(formatAmount(750, 'volume', 'metric')).toBe('750 ml')
    expect(formatAmount(750, 'volume', 'imperial')).toBe('25.4 fl oz')
    expect(formatAmount(5, 'distance', 'imperial')).toBe('3.11 mi')
    expect(formatAmount(5, 'distance', 'metric')).toBe('5 km')
  })

  it('an unknown units value falls back to metric', () => {
    expect(toDisplay(10, 'weight', undefined)).toBe(10)
    expect(unitLabel('weight', undefined)).toBe('kg')
  })
})
