/**
 * The e2e food database: the small oyl-data fixture (apps/strapi-oyl/test/fixtures/oyl-data,
 * six real foods) rebuilt at every backend start, never a downloaded release. Both backends
 * read OYL_DATA_SQLITE; an explicit value wins (e.g. to try the suite on a real release).
 */
import { buildOylDataFixture } from '../../strapi-oyl/scripts/build-oyl-data-fixture.mjs'

export function useOylDataFixture() {
  process.env.OYL_DATA_SQLITE ??= buildOylDataFixture()
  return process.env.OYL_DATA_SQLITE
}
