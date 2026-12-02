import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'vitest'

/**
 * /food-db response bodies both backends are held to: strapi-oyl writes them here, camis-php-oyl's
 * overlay test compares its own answers to the same files. Regenerate with UPDATE_GOLDEN=1, then
 * review the diff. Under CI a missing golden fails instead of being written.
 */
export const GOLDEN = join(__dirname, 'fixtures', 'oyl-data', 'golden')

export function golden(name: string, body: unknown) {
  const file = join(GOLDEN, `${name}.json`)
  if (!existsSync(file) && process.env['CI']) throw new Error(`missing golden ${file} — run UPDATE_GOLDEN=1 locally and commit it`)
  if (process.env['UPDATE_GOLDEN'] === '1' || !existsSync(file)) {
    mkdirSync(GOLDEN, { recursive: true })
    writeFileSync(file, JSON.stringify(body, null, 2) + '\n')
  }
  expect(body).toEqual(JSON.parse(readFileSync(file, 'utf8')))
}
