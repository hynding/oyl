import { describe, expect, it } from 'vitest'
import { createWriteOutbox } from '../../core/write-outbox.js'
import { memoryStorage } from './memory-storage-fake.js'
import { claimOutbox } from './outbox-owner.js'

function setup() {
  const storage = memoryStorage()
  let n = 0
  const outbox = createWriteOutbox(storage as any, 'oyl/write-outbox', () => new Date(), () => `m${++n}`)
  return { storage, outbox }
}

describe('claimOutbox', () => {
  it('keeps the queue for the account that filled it (re-login after an expired token)', () => {
    const { storage, outbox } = setup()
    claimOutbox(outbox, storage, 1)
    outbox.enqueue({ entity: 'profiles', op: 'save', payload: {}, baseUpdatedAt: null })
    expect(claimOutbox(outbox, storage, 1)).toBe(0)
    expect(outbox.size()).toBe(1)
  })

  it('drops writes queued under another account before they can flush into this one', () => {
    const { storage, outbox } = setup()
    claimOutbox(outbox, storage, 1)
    outbox.enqueue({ entity: 'profiles', op: 'save', payload: {}, baseUpdatedAt: null })
    outbox.enqueue({ entity: 'notes', op: 'save', payload: {}, baseUpdatedAt: null })
    let switched = 0
    expect(claimOutbox(outbox, storage, 2, () => { switched += 1 })).toBe(2)
    expect(outbox.size()).toBe(0)
    expect(switched).toBe(1)
    claimOutbox(outbox, storage, 2, () => { switched += 1 })
    expect(switched).toBe(1)
  })

  it('an outbox with no recorded owner (older build) is kept and claimed', () => {
    const { storage, outbox } = setup()
    outbox.enqueue({ entity: 'notes', op: 'save', payload: {}, baseUpdatedAt: null })
    expect(claimOutbox(outbox, storage, 7)).toBe(0)
    expect(storage.getItem('oyl/write-outbox-owner')).toBe('7')
  })
})
