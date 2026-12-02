import { describe, expect, it } from 'vitest'
import { DomainError } from '../core/domain-error.js'
import { assertSourceId, assertSourceRelease } from './seed-source.js'

const code = (fn: () => unknown): string | undefined => {
  try {
    fn()
  } catch (e) {
    return (e as DomainError).code
  }
  return undefined
}

describe('assertSourceId', () => {
  it('accepts oyl-data food ids', () => {
    for (const id of ['off:00051500241288', 'fdc:173944', 'manual:my_food-1']) expect(assertSourceId(id)).toBe(id)
  })

  it('rejects anything that is not <source>:<key>', () => {
    for (const id of ['', '00051500241288', 'OFF:1', 'off:', ':1', 'off:a b', 'off:1:2', `off:${'9'.repeat(65)}`]) {
      expect(code(() => assertSourceId(id)), id).toBe('INVALID_VALUE')
    }
  })
})

describe('assertSourceRelease', () => {
  it('accepts release tags, including dev and fixture builds', () => {
    for (const r of ['v2026.11.18', 'dev', 'fixture']) expect(assertSourceRelease(r)).toBe(r)
  })

  it('rejects empty, spaced or overlong tags', () => {
    for (const r of ['', 'v 1', 'v1/2', 'x'.repeat(65)]) expect(code(() => assertSourceRelease(r)), r).toBe('INVALID_VALUE')
  })
})
