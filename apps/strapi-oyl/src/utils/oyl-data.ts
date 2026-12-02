/// <reference path="./better-sqlite3.d.ts" />
import Database from 'better-sqlite3'

/**
 * Read-only access to the oyl-data food database (plan 2026-11-10-oyl-data-food-search, D1/D2).
 * Pure functions over a better-sqlite3 handle, plus a per-process memoized `getOylData(strapi)`.
 * The answers use oyl-data's own vocabulary (nutrient ids, per-100 g/ml values); all OYL mapping
 * lives in @oyl/all-of-oyl. camis-php-oyl's OylData.php ports these queries — keep the SQL,
 * order and weights identical.
 */

/** The oyl-data schema versions this code reads. Equal to OYL_DATA_SCHEMA_VERSION in scripts/oyl-data/release.env. */
export const SUPPORTED_SCHEMA = { top: 1, nutrition: 1 } as const

/** The four nutrients a search summary carries (`per100`). */
const SUMMARY_NUTRIENTS = ['energy', 'protein', 'carbohydrate', 'fat'] as const
type SummaryNutrient = (typeof SUMMARY_NUTRIENTS)[number]

const BARCODE = /^\d{8,14}$/
const CATEGORY = /^[a-z][a-z0-9_]{0,63}$/

/** Minimal surface of a better-sqlite3 Database used here (the package ships no types). */
export interface Db {
  readonly readonly: boolean
  prepare(sql: string): { get(...params: unknown[]): any; all(...params: unknown[]): any[] }
  pragma(source: string, options?: { simple?: boolean }): unknown
  exec(sql: string): unknown
  close(): void
}

export type FoodKind = 'product' | 'generic'

export type OylDataStatus =
  | { available: false }
  | {
      available: true
      release: string
      builtAt?: string
      schemaVersion: number
      counts: { products: number; generic: number }
    }

export type OylDataHandle = { db: Db; status: Extract<OylDataStatus, { available: true }> }

export type SearchParams = { q: string; kind?: FoodKind; category?: string; page: number; pageSize: number }

export type SeedServing = { size: number; unit: string; description?: string }

export type SeedFoodSummary = {
  id: string
  kind: FoodKind
  name: string
  brand?: string
  basis: '100g' | '100ml'
  serving?: SeedServing
  per100: Partial<Record<SummaryNutrient, number>>
  source: 'off' | 'fdc' | 'manual'
}

export type SeedFood = Omit<SeedFoodSummary, 'per100'> & {
  gtin?: string
  quantity?: string
  netGrams?: number
  servingsPerContainer?: number
  ingredientsText?: string
  allergens: string[]
  categories: string[]
  nutrients: Record<string, { per100: number; perServing?: number }>
  portions: Array<{ description: string; grams: number }>
  sourceRef: { id: string; url?: string; modified?: string }
}

// ---------------------------------------------------------------- query parsing

/**
 * The FTS5 MATCH expression for a typed query, or null when nothing searchable is left. Tokens are
 * letters/digits only (so no FTS syntax can get through), at most 8, every one quoted, the last a
 * prefix. Matches name/brand/description, never ingredients ("milk" must not return every bar).
 */
export function toMatchExpression(q: string): string | null {
  const tokens = q
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t !== '')
    .slice(0, 8)
  if (tokens.length === 0) return null
  const last = tokens.length - 1
  return `{name brand description}: ${tokens.map((t, i) => (i === last ? `"${t}"*` : `"${t}"`)).join(' ')}`
}

const intParam = (raw: unknown, name: string, min: number, max: number, dflt: number): number | string => {
  if (raw === undefined || raw === '') return dflt
  if (typeof raw !== 'string' && typeof raw !== 'number') return `${name} must be an integer ${min}–${max}`
  const s = String(raw).trim()
  if (!/^\d+$/.test(s)) return `${name} must be an integer ${min}–${max}`
  const n = Number(s)
  return n >= min && n <= max ? n : `${name} must be an integer ${min}–${max}`
}

/** Validate `?q=&kind=&category=&page=&pageSize=` against the D2 caps. */
export function parseSearchParams(query: Record<string, unknown>): { ok: true; value: SearchParams } | { ok: false; error: string } {
  const q = typeof query['q'] === 'string' ? query['q'].trim() : undefined
  if (q === undefined || q.length < 2 || q.length > 100) return { ok: false, error: 'q must be 2–100 characters' }
  const value: SearchParams = { q, page: 1, pageSize: 20 }

  const kind = query['kind']
  if (kind !== undefined && kind !== '') {
    if (kind !== 'product' && kind !== 'generic') return { ok: false, error: 'kind must be product or generic' }
    value.kind = kind
  }
  const category = query['category']
  if (category !== undefined && category !== '') {
    if (typeof category !== 'string' || !CATEGORY.test(category)) return { ok: false, error: 'category must be an oyl-data category id' }
    value.category = category
  }
  const page = intParam(query['page'], 'page', 1, 10, 1)
  if (typeof page === 'string') return { ok: false, error: page }
  const pageSize = intParam(query['pageSize'], 'pageSize', 1, 50, 20)
  if (typeof pageSize === 'string') return { ok: false, error: pageSize }
  value.page = page
  value.pageSize = pageSize
  return { ok: true, value }
}

// ---------------------------------------------------------------- opening

/**
 * Open the DB read-only and check it describes itself as a supported release. Never throws: an
 * absent, unreadable, unreleased or wrong-schema file is `{ ok: false, reason }` (for the log only;
 * the status endpoint never says why).
 */
export function openOylData(path: string): { ok: true; handle: OylDataHandle } | { ok: false; reason: string } {
  let db: Db | undefined
  try {
    db = new Database(path, { readonly: true, fileMustExist: true }) as Db
    db.pragma('query_only = ON')
    const meta = new Map<string, string>(
      (db.prepare('SELECT key, value FROM meta').all() as Array<{ key: string; value: string }>).map((r) => [r.key, r.value]),
    )
    const release = meta.get('release')
    if (!release) throw new Error('meta.release is missing (a local, unreleased build?)')
    const top = Number(meta.get('schema_version'))
    if (top !== SUPPORTED_SCHEMA.top) throw new Error(`meta.schema_version is ${meta.get('schema_version')}, supported ${SUPPORTED_SCHEMA.top}`)
    const nutrition = JSON.parse(meta.get('domains') ?? '{}')?.nutrition ?? {}
    if (nutrition.schema_version !== SUPPORTED_SCHEMA.nutrition) {
      throw new Error(`meta.domains.nutrition.schema_version is ${nutrition.schema_version}, supported ${SUPPORTED_SCHEMA.nutrition}`)
    }
    db.prepare('SELECT food_id FROM foods_fts LIMIT 1').all() // the FTS table is there and readable
    const builtAt = meta.get('built_at')
    return {
      ok: true,
      handle: {
        db,
        status: {
          available: true,
          release,
          ...(builtAt ? { builtAt } : {}),
          schemaVersion: top,
          counts: { products: Number(nutrition.products) || 0, generic: Number(nutrition.generic) || 0 },
        },
      },
    }
  } catch (err) {
    try {
      db?.close()
    } catch {
      /* already unusable */
    }
    return { ok: false, reason: `${path}: ${err instanceof Error ? err.message : String(err)}` }
  }
}

type StrapiLike = { config: { get(key: string): unknown }; log: { warn(msg: string): void } }

let memo: { handle?: OylDataHandle } | undefined

/**
 * The process-wide handle for `config/oyl-data.ts` → `sqlite`, or undefined when unavailable
 * (warned once). A new file takes effect on restart.
 */
export function getOylData(strapi: StrapiLike): OylDataHandle | undefined {
  if (!memo) {
    const path = String(strapi.config.get('oyl-data.sqlite') ?? '')
    const res = path ? openOylData(path) : { ok: false as const, reason: 'OYL_DATA_SQLITE is not set' }
    // (strapi-oyl compiles with strict: false, where `!res.ok` does not narrow — test the member)
    if ('handle' in res) memo = { handle: res.handle }
    else {
      memo = {}
      strapi.log.warn(`[oyl-data] food database unavailable — food search is off: ${res.reason}`)
    }
  }
  return memo.handle
}

/** Forget the memoized handle (tests). */
export function resetOylData(): void {
  memo?.handle?.db.close()
  memo = undefined
}

// ---------------------------------------------------------------- queries

const SUMMARY_COLUMNS = 'f.id, f.kind, f.name, f.brand, f.basis, f.serving_size, f.serving_unit, f.serving_description, f.source'

type FoodRow = {
  id: string
  kind: FoodKind
  name: string
  brand: string | null
  basis: '100g' | '100ml'
  serving_size: number | null
  serving_unit: string | null
  serving_description: string | null
  source: 'off' | 'fdc' | 'manual'
}

function baseOf(r: FoodRow): Omit<SeedFoodSummary, 'per100' | 'source'> {
  // Keys in D2 order (id, kind, name, brand?, basis, serving?) so the golden bodies read as the contract.
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    ...(r.brand ? { brand: r.brand } : {}),
    basis: r.basis,
    ...(r.serving_size != null && r.serving_unit
      ? { serving: { size: r.serving_size, unit: r.serving_unit, ...(r.serving_description ? { description: r.serving_description } : {}) } }
      : {}),
  }
}

/** Barcode → food id: the raw scan, then its GTIN-14 form. */
function resolveBarcode(db: Db, code: string): string | undefined {
  if (!BARCODE.test(code)) return undefined
  const stmt = db.prepare('SELECT food_id FROM food_barcodes WHERE barcode = ?')
  return (stmt.get(code) ?? stmt.get(code.padStart(14, '0')))?.food_id
}

/** `AND …` filters for kind/category (category matches itself and every descendant). */
function filters(p: SearchParams): { sql: string; params: unknown[] } {
  let sql = ''
  const params: unknown[] = []
  if (p.kind) {
    sql += ' AND f.kind = ?'
    params.push(p.kind)
  }
  if (p.category) {
    sql +=
      ' AND f.id IN (SELECT fc.food_id FROM food_categories fc WHERE fc.category_id IN (' +
      'WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT c.id FROM categories c JOIN tree t ON c.parent = t.id) SELECT id FROM tree))'
    params.push(p.category)
  }
  return { sql, params }
}

/**
 * Search foods. A barcode-shaped `q` resolves through food_barcodes (0 or 1 items, never an error);
 * otherwise FTS5 ranked by bm25 (name 10, brand 4, description 2, ingredients 0.5) then name length.
 */
export function search(db: Db, p: SearchParams): { items: SeedFoodSummary[]; hasMore: boolean } {
  const f = filters(p)
  let rows: FoodRow[]
  let hasMore = false
  if (BARCODE.test(p.q)) {
    const id = resolveBarcode(db, p.q)
    rows = id ? db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM foods f WHERE f.id = ?${f.sql}`).all(id, ...f.params) : []
  } else {
    const match = toMatchExpression(p.q)
    if (!match) return { items: [], hasMore: false }
    rows = db
      .prepare(
        `SELECT ${SUMMARY_COLUMNS} FROM foods_fts JOIN foods f ON f.id = foods_fts.food_id` +
          ` WHERE foods_fts MATCH ?${f.sql}` +
          ' ORDER BY bm25(foods_fts, 0, 10, 4, 2, 0.5), length(f.name), f.id LIMIT ? OFFSET ?',
      )
      .all(match, ...f.params, p.pageSize + 1, (p.page - 1) * p.pageSize)
    hasMore = rows.length > p.pageSize
    rows = rows.slice(0, p.pageSize)
  }
  if (rows.length === 0) return { items: [], hasMore: false }

  const per100 = new Map<string, SeedFoodSummary['per100']>(rows.map((r) => [r.id, {}]))
  const nutrientRows = db
    .prepare(
      `SELECT food_id, nutrient_id, per_100 FROM food_nutrients WHERE food_id IN (${rows.map(() => '?').join(',')})` +
        ` AND nutrient_id IN (${SUMMARY_NUTRIENTS.map(() => '?').join(',')})`,
    )
    .all(...rows.map((r) => r.id), ...SUMMARY_NUTRIENTS) as Array<{ food_id: string; nutrient_id: SummaryNutrient; per_100: number }>
  for (const n of nutrientRows) per100.get(n.food_id)![n.nutrient_id] = n.per_100

  return { items: rows.map((r) => ({ ...baseOf(r), per100: per100.get(r.id)!, source: r.source })), hasMore }
}

/** One food in full (D2 `SeedFood`), or undefined. */
export function getFood(db: Db, id: string): SeedFood | undefined {
  const r = db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS}, f.gtin, f.quantity, f.net_grams, f.servings_per_container, f.ingredients_text,` +
        ' f.source_id, f.source_url, f.source_modified FROM foods f WHERE f.id = ?',
    )
    .get(id) as
    | (FoodRow & {
        gtin: string | null
        quantity: string | null
        net_grams: number | null
        servings_per_container: number | null
        ingredients_text: string | null
        source_id: string
        source_url: string | null
        source_modified: string | null
      })
    | undefined
  if (!r) return undefined

  const allergens = (
    db.prepare("SELECT allergen_id FROM food_allergens WHERE food_id = ? AND kind = 'contains' ORDER BY allergen_id").all(id) as Array<{
      allergen_id: string
    }>
  ).map((a) => a.allergen_id)
  const categories = (
    db.prepare('SELECT category_id FROM food_categories WHERE food_id = ? ORDER BY category_id').all(id) as Array<{ category_id: string }>
  ).map((c) => c.category_id)
  const portions = (
    db.prepare('SELECT description, grams FROM food_portions WHERE food_id = ? ORDER BY rowid').all(id) as Array<{ description: string; grams: number }>
  ).map((p) => ({ description: p.description, grams: p.grams }))
  // Keys in D2 order: the summary fields, then the detail fields, then sourceRef.
  const food: SeedFood = {
    ...baseOf(r),
    source: r.source,
    ...(r.gtin ? { gtin: r.gtin } : {}),
    ...(r.quantity ? { quantity: r.quantity } : {}),
    ...(r.net_grams != null ? { netGrams: r.net_grams } : {}),
    ...(r.servings_per_container != null ? { servingsPerContainer: r.servings_per_container } : {}),
    ...(r.ingredients_text ? { ingredientsText: r.ingredients_text } : {}),
    allergens,
    categories,
    nutrients: {},
    portions,
    sourceRef: {
      id: r.source_id,
      ...(r.source_url ? { url: r.source_url } : {}),
      ...(r.source_modified ? { modified: r.source_modified } : {}),
    },
  }

  const nutrients = db
    .prepare('SELECT n.nutrient_id, n.per_100, n.per_serving FROM food_nutrients n JOIN nutrients d ON d.id = n.nutrient_id WHERE n.food_id = ? ORDER BY d.sort')
    .all(id) as Array<{ nutrient_id: string; per_100: number; per_serving: number | null }>
  for (const n of nutrients) {
    food.nutrients[n.nutrient_id] = n.per_serving != null ? { per100: n.per_100, perServing: n.per_serving } : { per100: n.per_100 }
  }
  return food
}

/** The food a scanned barcode names (raw or GTIN-14 form), or undefined. */
export function getByBarcode(db: Db, code: string): SeedFood | undefined {
  const id = resolveBarcode(db, code)
  return id ? getFood(db, id) : undefined
}
