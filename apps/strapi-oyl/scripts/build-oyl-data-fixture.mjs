#!/usr/bin/env node
// Build the oyl-data fixture DB from committed SQL (test/fixtures/oyl-data/{schema,fixture}.sql):
// real rows from the pinned release, meta.release = 'fixture'. Strapi tests and both e2e backends
// point OYL_DATA_SQLITE at it, so nothing in the test path downloads the real 84 MB release.
//
//   node scripts/build-oyl-data-fixture.mjs [--out <file>]
//     default: <app>/.tmp/oyl-data-fixture/current/oyl-data.sqlite  (mirrors fetch.sh's layout)
//
// Idempotent and atomic: builds a temp file beside the target, then renames it over the target,
// so a reader never sees a half-built file.
import { mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FIXTURES = join(APP, 'test', 'fixtures', 'oyl-data')
export const DEFAULT_OUT = join(APP, '.tmp', 'oyl-data-fixture', 'current', 'oyl-data.sqlite')

export function buildOylDataFixture(out = DEFAULT_OUT) {
  const target = resolve(out)
  mkdirSync(dirname(target), { recursive: true })
  const tmp = `${target}.${process.pid}.tmp`
  rmSync(tmp, { force: true })
  try {
    const db = new Database(tmp)
    try {
      // Reference rows are dumped in id order (a child category can precede its parent), so load
      // with FK enforcement off, then require the finished file to be fully consistent.
      db.pragma('foreign_keys = OFF')
      db.exec(readFileSync(join(FIXTURES, 'schema.sql'), 'utf8'))
      db.exec(`BEGIN; ${readFileSync(join(FIXTURES, 'fixture.sql'), 'utf8')}; COMMIT;`)
      const broken = db.pragma('foreign_key_check')
      if (broken.length) throw new Error(`fixture.sql breaks foreign keys: ${JSON.stringify(broken.slice(0, 5))}`)
      db.exec("INSERT INTO foods_fts(foods_fts) VALUES('optimize')")
      db.exec('VACUUM')
    } finally {
      db.close()
    }
    renameSync(tmp, target)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
  return target
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  let out
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) out = args[++i]
    else {
      console.error(`build-oyl-data-fixture: unknown argument: ${args[i]}`)
      process.exit(1)
    }
  }
  console.log(`oyl-data fixture -> ${buildOylDataFixture(out)}`)
}
