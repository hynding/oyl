import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * The oyl-data fixture DB (Strapi tests + both e2e backends point OYL_DATA_SQLITE at it).
 * Real rows from the pinned release, built from committed SQL — tests never download anything.
 */
const APP = resolve(__dirname, '..')
const BUILDER = join(APP, 'scripts', 'build-oyl-data-fixture.mjs')
const build = (out: string) => spawnSync(process.execPath, [BUILDER, '--out', out], { encoding: 'utf8' })

let dir: string
let out: string
let db: Database.Database

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'oyl-data-fixture-'))
  out = join(dir, 'current', 'oyl-data.sqlite')
  const res = build(out)
  expect(res.status, res.stderr).toBe(0)
  db = new Database(out, { readonly: true, fileMustExist: true })
})
afterAll(() => {
  db?.close()
  rmSync(dir, { recursive: true, force: true })
})

const meta = (key: string) => (db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined)?.value

describe('oyl-data fixture DB', () => {
  it('opens read-only and refuses writes', () => {
    expect(db.readonly).toBe(true)
    expect(() => db.exec("INSERT INTO meta VALUES ('x', 'y')")).toThrow(/readonly/i)
  })

  it('describes itself: meta.release = fixture, schema version 1 top-level and for nutrition', () => {
    expect(meta('release')).toBe('fixture')
    expect(meta('schema_version')).toBe('1')
    expect(JSON.parse(meta('domains') ?? '{}').nutrition.schema_version).toBe(1)
  })

  it('full-text prefix search finds the banana', () => {
    const ids = db.prepare(`SELECT food_id FROM foods_fts WHERE foods_fts MATCH '"banana"*'`).all() as Array<{ food_id: string }>
    expect(ids.map((r) => r.food_id)).toContain('fdc:173944')
  })

  it('resolves every scanned form of the Jif barcode', () => {
    for (const code of ['051500241288', '0051500241288', '00051500241288']) {
      const row = db.prepare('SELECT food_id FROM food_barcodes WHERE barcode = ?').get(code) as { food_id: string } | undefined
      expect(row?.food_id, code).toBe('off:00051500241288')
    }
  })

  it('holds the D6 foods with their related rows and the full reference tables', () => {
    const ids = (db.prepare('SELECT id FROM foods ORDER BY id').all() as Array<{ id: string }>).map((r) => r.id)
    expect(ids).toEqual([
      'fdc:173944', 'fdc:2706887',
      'off:00000008770000', 'off:00051500241288', 'off:00051500255377', 'off:00070552502000',
    ])
    const count = (sql: string, ...p: unknown[]) => (db.prepare(sql).get(...p) as { n: number }).n
    expect(count("SELECT count(*) n FROM food_portions WHERE food_id = 'fdc:173944'")).toBe(8)
    expect(count("SELECT count(*) n FROM food_nutrients WHERE food_id = 'off:00051500241288' AND per_serving IS NOT NULL")).toBeGreaterThan(0)
    expect(count("SELECT count(*) n FROM food_nutrients WHERE food_id = 'off:00051500255377' AND per_serving IS NOT NULL")).toBe(0)
    expect(count("SELECT count(*) n FROM food_nutrients WHERE food_id = 'fdc:173944' AND nutrient_id IN ('caffeine', 'water')")).toBe(2)
    expect(count("SELECT count(*) n FROM food_categories WHERE food_id = 'fdc:173944' AND category_id = 'fruit'")).toBe(1)
    expect(count("SELECT count(*) n FROM categories WHERE id = 'fruit' AND parent = 'produce'")).toBe(1)
    expect(count('SELECT count(*) n FROM foods_fts')).toBe(6)
    // reference tables are whole (as in v2026.11.18)
    expect(count('SELECT count(*) n FROM nutrients')).toBe(45)
    expect(count('SELECT count(*) n FROM categories')).toBe(47)
    expect(count('SELECT count(*) n FROM units')).toBe(17)
    expect(count('SELECT count(*) n FROM allergens')).toBe(15)
    // the counts the status endpoint will report agree with the rows
    const nutrition = JSON.parse(meta('domains') ?? '{}').nutrition
    expect(nutrition.products).toBe(count("SELECT count(*) n FROM foods WHERE kind = 'product'"))
    expect(nutrition.generic).toBe(count("SELECT count(*) n FROM foods WHERE kind = 'generic'"))
  })

  it('carries oyl-data schema.sql verbatim (plus meta), naming the oyl-data commit it came from', () => {
    const schema = readFileSync(join(APP, 'test', 'fixtures', 'oyl-data', 'schema.sql'), 'utf8')
    expect(schema).toMatch(/hynding\/oyl-data@[0-9a-f]{7,40}/)
    expect(schema).toContain('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);')
    expect(schema).toContain('CREATE VIRTUAL TABLE foods_fts USING fts5')
  })

  it('rebuilds idempotently and atomically: same rows, no temp files left beside it', () => {
    const before = statSync(out).mtimeMs
    const res = build(out)
    expect(res.status, res.stderr).toBe(0)
    expect(statSync(out).mtimeMs).toBeGreaterThanOrEqual(before)
    expect(readdirSync(join(dir, 'current'))).toEqual(['oyl-data.sqlite'])
    const again = new Database(out, { readonly: true })
    try {
      expect((again.prepare('SELECT count(*) n FROM foods').get() as { n: number }).n).toBe(6)
    } finally {
      again.close()
    }
  })

  it('defaults to .tmp/oyl-data-fixture/current/oyl-data.sqlite inside the app', () => {
    const src = readFileSync(BUILDER, 'utf8')
    expect(src).toContain("'.tmp', 'oyl-data-fixture', 'current', 'oyl-data.sqlite'")
    expect(existsSync(join(APP, '.gitignore')) && readFileSync(join(APP, '.gitignore'), 'utf8')).toMatch(/^\.tmp\/$/m)
  })
})
