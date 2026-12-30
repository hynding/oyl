import { describe, expect, it } from 'vitest'
import { errorText } from './form-errors.js'

describe('errorText', () => {
  it('rewords the domain constructors\' field-name messages', () => {
    expect(errorText(new Error('text must be non-empty'))).toBe('Write something first')
    expect(errorText(new Error('title must be non-empty'))).toBe('Give it a title')
    expect(errorText(new Error('name must be non-empty'))).toBe('Give it a name')
    expect(errorText(new Error('occasion name must be non-empty'))).toBe('Name the occasion')
  })
  it('passes other messages through, capitalised', () => {
    expect(errorText(new Error('Amount must be positive'))).toBe('Amount must be positive')
    expect(errorText(new Error('invalid day: 2026-13-01'))).toBe('Invalid day: 2026-13-01')
    expect(errorText('plain')).toBe('Plain')
  })
})
