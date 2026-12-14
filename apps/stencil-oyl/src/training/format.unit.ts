import { describe, expect, it } from 'vitest'
import { Activity, ActivitySession, Quantity } from '@oyl/all-of-oyl'
import { repeatMessage, sessionLabel, sessionLines, sessionValue, unslug } from './format.js'

const run = new Activity({ name: 'Morning run', slug: 'run' })
const at = new Date('2026-12-01T07:05:00')

describe('training format', () => {
  it('labels a session by its catalog name, falling back to the snapshotted slug', () => {
    const s = new ActivitySession({ occurredAt: at, activity: run })
    expect(sessionLabel(s, new Map([[run.id as string, run.name]]))).toBe('Morning run')
    expect(sessionLabel(s, new Map())).toBe('Run')
    expect(unslug('push_ups')).toBe('Push ups')
  })

  it('values minutes first, then distance; lines carry the note and clock time', () => {
    const s = new ActivitySession({ occurredAt: at, activity: run, note: 'easy pace', quantities: [Quantity.of(5.25, 'km'), Quantity.of(32, 'minutes')] })
    expect(sessionValue(s)).toBe('32 min · 5.25 km')
    expect(sessionLines(s)).toEqual(['easy pace', expect.stringMatching(/7:05|07:05/)])
    expect(sessionValue(s, 'imperial')).toBe('32 min · 3.26 mi')
  })

  it('a bare session has an empty value and only the time line', () => {
    const s = new ActivitySession({ occurredAt: at, activity: run })
    expect(sessionValue(s)).toBe('')
    expect(sessionLines(s)).toHaveLength(1)
  })
})

describe('repeatMessage', () => {
  const r = (over: Partial<{ added: number; total: number; plannedWeeks: number; pastWeeks: number; error: string }>) => ({ added: 0, total: 0, plannedWeeks: 0, pastWeeks: 0, ...over })
  it('says what was added and which weeks were left alone', () => {
    expect(repeatMessage(r({ added: 6, total: 6 }))).toBe('Added 6 workouts')
    expect(repeatMessage(r({ added: 1, total: 1, plannedWeeks: 2, pastWeeks: 1 }))).toBe('Added 1 workout · 2 weeks already planned, left as is · 1 week already past')
    expect(repeatMessage(r({ plannedWeeks: 1 }))).toBe('Nothing to add: 1 week already planned, left as is')
    expect(repeatMessage(r({}))).toBe('Nothing to add')
    expect(repeatMessage(r({ total: 3, error: 'quota' }))).toBe('Saving failed (quota). Nothing was added; try again.')
    expect(repeatMessage(r({ added: 2, total: 5, error: 'quota' }))).toMatch(/^Added 2 of 5, then saving failed \(quota\)\./)
  })
})
