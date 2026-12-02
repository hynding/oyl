import { describe, expect, it } from 'vitest'
import { Id } from './id.js'
import { uuidV5 } from './uuid-v5.js'

const DNS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8'
const URL_NS = '6ba7b811-9dad-11d1-80b4-00c04fd430c8'

describe('uuidV5 (RFC 4122 name-based, SHA-1)', () => {
  it('matches reference vectors (Python uuid.uuid5)', () => {
    expect(uuidV5(DNS, 'python.org')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d')
    expect(uuidV5(DNS, '')).toBe('4ebd0208-8328-5d69-8c44-ec50939c0967')
    expect(uuidV5(DNS, 'x'.repeat(200))).toBe('ddcc691a-b8e2-53e5-b059-6a232874b2eb') // multi-block SHA-1
    expect(uuidV5(URL_NS, 'https://hynding.org/é✓')).toBe('f34cb449-4ce7-5fd3-8139-42926ed8cd90') // UTF-8 names
  })

  it('is a valid domain Id with version 5 and the RFC variant', () => {
    const id = uuidV5(DNS, 'anything')
    expect(Id.of(id)).toBe(id)
    expect(id[14]).toBe('5')
    expect('89ab').toContain(id[19])
  })

  it('accepts an upper-case namespace and rejects a malformed one', () => {
    expect(uuidV5(DNS.toUpperCase(), 'python.org')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d')
    expect(() => uuidV5('not-a-uuid', 'x')).toThrow()
  })
})
