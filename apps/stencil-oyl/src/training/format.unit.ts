import { describe, expect, it } from 'vitest'
import { Activity, ActivitySession, Quantity } from '@oyl/all-of-oyl'
import { sessionLabel, sessionLines, sessionValue, unslug } from './format.js'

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
