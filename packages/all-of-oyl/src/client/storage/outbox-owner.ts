import type { WriteOutbox } from '../../core/write-outbox.js'
import type { StorageLike } from '../ports.js'
import { OUTBOX_OWNER_KEY } from './keys.js'

/**
 * The outbox is per browser, not per account. Before a signed-in session flushes it, claim
 * it for that account: writes queued under a DIFFERENT account are dropped (they would
 * otherwise land in this one — e.g. A's unsynced profile overwriting B's). The same account
 * signing back in (an expired token, a re-login) keeps its queue. `onSwitch` runs when the
 * browser changes hands, to drop other per-account local state (the profile snapshot).
 * Returns how many writes were dropped.
 */
export function claimOutbox(outbox: Pick<WriteOutbox, 'peekAll' | 'ack'>, storage: Pick<StorageLike, 'getItem' | 'setItem'>, userId: number | string, onSwitch?: () => void): number {
  const me = String(userId)
  const owner = storage.getItem(OUTBOX_OWNER_KEY)
  let dropped = 0
  if (owner !== null && owner !== '' && owner !== me) {
    for (const m of outbox.peekAll()) { outbox.ack(m.id); dropped += 1 }
    onSwitch?.()
  }
  storage.setItem(OUTBOX_OWNER_KEY, me)
  return dropped
}
