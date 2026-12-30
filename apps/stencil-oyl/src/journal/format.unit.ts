import { describe, expect, it } from 'vitest'
import { measurementText, measurementUnit, metricLabel, metricDimension, parseTags, TAG_RE } from './format.js'

describe('measurementUnit', () => {
  it('maps known keys and falls back to empty', () => {
    expect(measurementUnit('body.weight_kg')).toBe('kg')
    expect(measurementUnit('sleep.hours')).toBe('h')
    expect(measurementUnit('screen.minutes')).toBe('min')
    expect(measurementUnit('mood.score')).toBe('')
    expect(measurementUnit('custom.pushups')).toBe('')
  })
})

describe('tags', () => {
  it('splits on whitespace and commas', () => {
    expect(parseTags('walking, evening  calm')).toEqual(['walking', 'evening', 'calm'])
    expect(parseTags('')).toEqual([])
  })
  it('validates slugs', () => {
    expect(TAG_RE.test('long-way')).toBe(true)
    expect(TAG_RE.test('Bad')).toBe(false)
    expect(TAG_RE.test('a--b')).toBe(false)
  })
})

describe('journal format', () => {
  it('weight is the convertible metric', () => {
    expect(metricDimension('body.weight_kg')).toBe('weight')
    expect(metricDimension('sleep.hours')).toBeUndefined()
  })

  it('shows weight in the person\'s units and other metrics as stored', () => {
    expect(measurementText('body.weight_kg', 82.5, 'metric')).toBe('Weight · 82.5 kg')
    expect(measurementText('body.weight_kg', 81.6466, 'imperial')).toBe('Weight · 180 lb')
    expect(measurementText('sleep.hours', 7.5, 'imperial')).toBe('Sleep · 7.5 h')
    expect(measurementText('mood.score', 4, 'metric')).toBe('Mood · 4')
  })
})

describe('metricLabel', () => {
  it('names the known metrics and humanizes a custom key', () => {
    expect(metricLabel('body.weight_kg')).toBe('Weight')
    expect(metricLabel('screen.minutes')).toBe('Screen time')
    expect(metricLabel('custom.push_ups')).toBe('Push ups')
  })
})
