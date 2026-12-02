import { DomainError } from '../core/domain-error.js'

/**
 * Where a catalog item was copied from: an oyl-data food id (`off:00051500241288`,
 * `fdc:173944`) and the release tag it was copied out of (`v2026.11.18`; `dev`/`fixture`
 * builds too). Copies are snapshots — these only record provenance, for attribution and a
 * later "update from source".
 */
const SOURCE_ID_RE = /^[a-z]{1,16}:[A-Za-z0-9_-]{1,64}$/
const SOURCE_RELEASE_RE = /^[A-Za-z0-9._-]{1,64}$/

export function assertSourceId(value: string): string {
  if (!SOURCE_ID_RE.test(value)) throw new DomainError('INVALID_VALUE', `not a seed source id: "${value}" (expected <source>:<key>)`)
  return value
}

export function assertSourceRelease(value: string): string {
  if (!SOURCE_RELEASE_RE.test(value)) throw new DomainError('INVALID_VALUE', `not a seed release tag: "${value}"`)
  return value
}

/** Decode an optional string field: absent stays absent, a non-string is MALFORMED_JSON. */
export function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new DomainError('MALFORMED_JSON', `${field} must be a string`)
  return value
}
