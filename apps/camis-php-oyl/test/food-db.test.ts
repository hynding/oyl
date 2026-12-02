import { execFileSync, spawnSync } from "node:child_process"
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as strapi from "../../strapi-oyl/src/utils/oyl-data.js"

/**
 * camis-php-oyl's /food-db/* (overlay) is held to strapi-oyl's contract: the same SQL answers and the
 * same golden bodies (apps/strapi-oyl/test/fixtures/oyl-data/golden, written by strapi-oyl's tests).
 * The HTTP contract is pure PHP (App\Support\OylFoodDb over App\Support\OylData), so it runs here
 * with `php` alone — no generated Laravel app needed.
 */
const PKG = resolve(__dirname, "..")
const REPO = resolve(PKG, "..", "..")
const OVERLAY = resolve(PKG, "overlay")
const oylData = resolve(OVERLAY, "app/Support/OylData.php")
const oylFoodDb = resolve(OVERLAY, "app/Support/OylFoodDb.php")
const controller = resolve(OVERLAY, "app/Http/Controllers/Api/FoodDbController.php")
const routes = resolve(OVERLAY, "routes/api-custom.php")
const oylConfig = resolve(OVERLAY, "config/oyl.php")
const STRAPI = resolve(REPO, "apps", "strapi-oyl")
const GOLDEN = resolve(STRAPI, "test", "fixtures", "oyl-data", "golden")

const hasPhp = (): boolean => {
  try {
    execFileSync("php", ["--version"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}
const golden = (name: string): unknown => JSON.parse(readFileSync(join(GOLDEN, `${name}.json`), "utf8"))

/** Run a PHP snippet with OylData + OylFoodDb loaded; `$args` is the decoded JSON argument. */
const php = <T>(body: string, args: unknown): T => {
  const script = `require ${JSON.stringify(oylData)}; require ${JSON.stringify(oylFoodDb)};
    use App\\Support\\OylData; use App\\Support\\OylFoodDb;
    $args = json_decode($argv[1], true);
    ${body}`
  const out = execFileSync("php", ["-d", "error_reporting=E_ALL", "-d", "display_errors=stderr", "-r", script, JSON.stringify(args)], {
    encoding: "utf8",
  })
  return JSON.parse(out) as T
}

type Http = { status: number; headers: Record<string, string>; body: unknown }
type Call = { route: "status" | "search" | "findOne" | "barcode"; arg?: string; query?: Record<string, string> }

/** Answer HTTP calls through OylFoodDb, over `path` (or with no database when path is null). */
const http = (path: string | null, calls: Call[]): Http[] =>
  php<Http[]>(
    `$opened = 0;
     $handle = function () use ($args, &$opened) {
       $opened++;
       if ($args['path'] === null) return null;
       $res = OylData::open($args['path']);
       return $res['ok'] ? $res['handle'] : null;
     };
     $out = [];
     foreach ($args['calls'] as $c) {
       $r = match ($c['route']) {
         'status' => OylFoodDb::status($handle),
         'search' => OylFoodDb::search($handle, $c['query'] ?? []),
         'findOne' => OylFoodDb::findOne($handle, $c['arg']),
         'barcode' => OylFoodDb::barcode($handle, $c['arg']),
       };
       $r['headers'] = (object) $r['headers']; // an empty PHP array would encode as []
       $out[] = $r;
     }
     echo json_encode($out);`,
    { path, calls },
  )

let dir: string
let fixture: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "camis-food-db-"))
  fixture = join(dir, "current", "oyl-data.sqlite")
  const res = spawnSync(process.execPath, [resolve(STRAPI, "scripts", "build-oyl-data-fixture.mjs"), "--out", fixture], { encoding: "utf8" })
  if (res.status !== 0) throw new Error(res.stderr)
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe.skipIf(!hasPhp())("OylFoodDb answers exactly as strapi-oyl (golden bodies)", () => {
  it("every golden has a PHP case (no contract body left unchecked)", () => {
    expect(readdirSync(GOLDEN).sort()).toEqual([
      "error-400-barcode.json", "error-400-q.json", "error-404-food.json", "error-503.json",
      "food-banana.json", "food-jif-creamy.json", "search-banana.json", "search-barcode.json",
      "status-unavailable.json", "status.json",
    ])
  })

  it("status, search, foods, barcodes and their errors match the goldens", () => {
    const cases: Array<[string, Call, number]> = [
      ["status", { route: "status" }, 200],
      ["search-banana", { route: "search", query: { q: "banana" } }, 200],
      ["search-barcode", { route: "search", query: { q: "051500241288" } }, 200],
      ["food-jif-creamy", { route: "findOne", arg: "off:00051500241288" }, 200],
      ["food-banana", { route: "findOne", arg: "fdc:173944" }, 200],
      ["error-400-q", { route: "search", query: { q: "a" } }, 400],
      ["error-404-food", { route: "findOne", arg: "off:00000000000000" }, 404],
      ["error-400-barcode", { route: "barcode", arg: "12ab" }, 400],
    ]
    const answers = http(fixture, cases.map(([, c]) => c))
    cases.forEach(([name, , status], i) => {
      expect(answers[i]!.status, name).toBe(status)
      expect(answers[i]!.body, name).toEqual(golden(name))
    })
  })

  it("with no database: status unavailable, data routes 503 — after params are validated", () => {
    const [status, search, food, code, bad] = http(null, [
      { route: "status" },
      { route: "search", query: { q: "banana" } },
      { route: "findOne", arg: "fdc:173944" },
      { route: "barcode", arg: "051500241288" },
      { route: "search", query: { q: "a" } },
    ])
    expect(status).toMatchObject({ status: 200, body: golden("status-unavailable") })
    for (const r of [search, food, code]) expect(r).toMatchObject({ status: 503, body: golden("error-503") })
    expect(bad!.status).toBe(400)
  })

  it("cache headers: search 5 minutes, foods and barcodes a day, all private; status none", () => {
    const [status, search, food, code] = http(fixture, [
      { route: "status" },
      { route: "search", query: { q: "banana" } },
      { route: "findOne", arg: "fdc:173944" },
      { route: "barcode", arg: "00051500241288" },
    ])
    expect(status!.headers).toEqual({})
    expect(search!.headers).toEqual({ "Cache-Control": "private, max-age=300" })
    expect(food!.headers).toEqual({ "Cache-Control": "private, max-age=86400" })
    expect(code!.headers).toEqual({ "Cache-Control": "private, max-age=86400" })
  })

  it("barcodes: every scanned form resolves; unknown is 404; malformed is 400", () => {
    const answers = http(fixture, [
      ...["051500241288", "0051500241288", "00051500241288"].map((arg) => ({ route: "barcode" as const, arg })),
      { route: "barcode", arg: "12345678" },
      { route: "barcode", arg: "123456789012345" },
    ])
    for (const r of answers.slice(0, 3)) expect(r).toMatchObject({ status: 200, body: golden("food-jif-creamy") })
    expect(answers[3]!.status).toBe(404)
    expect(answers[4]!.status).toBe(400)
  })

  it("a malformed food id is a plain 404 (never reaches SQL)", () => {
    for (const r of http(fixture, [{ route: "findOne", arg: "nope" }, { route: "findOne", arg: "off:' OR 1=1" }])) {
      expect(r).toMatchObject({ status: 404, body: golden("error-404-food") })
    }
  })

  it("does not open the database for status-free bad requests", () => {
    const opened = php<number>(
      `$opened = 0; $h = function () use (&$opened) { $opened++; return null; };
       OylFoodDb::search($h, ['q' => 'a']); OylFoodDb::barcode($h, 'x'); OylFoodDb::findOne($h, 'nope');
       echo json_encode($opened);`,
      null,
    )
    expect(opened).toBe(0)
  })
})

describe.skipIf(!hasPhp())("OylData matches strapi-oyl's oyl-data.ts query for query", () => {
  let h: strapi.OylDataHandle
  beforeAll(() => {
    const res = strapi.openOylData(fixture)
    if (!("handle" in res)) throw new Error(res.reason)
    h = res.handle
  })
  afterAll(() => h?.db.close())

  it("toMatchExpression on the same inputs", () => {
    const inputs = ["Peanut  Butt", `"Jif" peanut-butter* OR (x)`, "café crème", "a b c d e f g h i", " -- ** \"\" ", "ＢＡＮＡＮＡ", "Ⅻ ½ 2%"]
    expect(php<unknown[]>(`echo json_encode(array_map(fn ($q) => OylData::toMatchExpression($q), $args));`, inputs)).toEqual(
      inputs.map((q) => strapi.toMatchExpression(q)),
    )
  })

  it("parseSearchParams on the same queries (values and error messages)", () => {
    const queries: Array<Record<string, string>> = [
      { q: "  banana " }, {}, { q: "a" }, { q: "x".repeat(101) }, { q: "pb", kind: "product", category: "nuts_seeds", page: "10", pageSize: "50" },
      { q: "ab", kind: "meal" }, { q: "ab", category: "Fruit; DROP" }, { q: "ab", page: "0" }, { q: "ab", page: "11" },
      { q: "ab", page: "1.5" }, { q: "ab", pageSize: "51" }, { q: "ab", pageSize: "ten" }, { q: "ab", page: " 2 " }, { q: "ab", kind: "" },
    ]
    expect(php<unknown[]>(`echo json_encode(array_map(fn ($q) => OylData::parseSearchParams($q), $args));`, queries)).toEqual(
      queries.map((q) => strapi.parseSearchParams(q)),
    )
  })

  it("search returns the same items in the same order for every filter and page", () => {
    const queries: Array<Record<string, string>> = [
      { q: "banana" }, { q: "peanut butt" }, { q: "peanut", kind: "product" }, { q: "peanut", kind: "generic" },
      { q: "banana", category: "produce" }, { q: "banana", category: "snacks" }, { q: "peanut", pageSize: "1" },
      { q: "peanut", pageSize: "1", page: "2" }, { q: "jif" }, { q: "lemonade" }, { q: "sugar" }, { q: "simply lem" },
      { q: "051500241288" }, { q: "0051500241288" }, { q: "12345678" }, { q: "8770000" + "0" }, { q: "-- **" },
      { q: "051500241288", kind: "generic" }, { q: "slider" }, { q: "pretzel", category: "snacks" },
    ]
    const phpAnswers = php<unknown[]>(
      `$h = OylData::open($args['path'])['handle'];
       echo json_encode(array_map(fn ($q) => OylData::search($h['pdo'], OylData::parseSearchParams($q)['value']), $args['queries']));`,
      { path: fixture, queries },
    )
    const nodeAnswers = queries.map((q) => {
      const p = strapi.parseSearchParams(q)
      if (!("value" in p)) throw new Error(p.error)
      return strapi.search(h.db, p.value)
    })
    expect(phpAnswers).toEqual(nodeAnswers)
    expect(nodeAnswers.some((a) => a.items.length > 0)).toBe(true)
  })

  it("getFood / getByBarcode agree for every fixture food and some misses", () => {
    const ids = ["fdc:173944", "fdc:2706887", "off:00000008770000", "off:00051500241288", "off:00051500255377", "off:00070552502000", "off:00000000000000"]
    const codes = ["051500241288", "08770000", "00070552502000", "12345678", "abc"]
    const phpAnswers = php<{ foods: unknown[]; codes: unknown[] }>(
      `$pdo = OylData::open($args['path'])['handle']['pdo'];
       echo json_encode([
         'foods' => array_map(fn ($id) => OylData::getFood($pdo, $id), $args['ids']),
         'codes' => array_map(fn ($c) => OylData::getByBarcode($pdo, $c), $args['codes']),
       ]);`,
      { path: fixture, ids, codes },
    )
    expect(phpAnswers.foods).toEqual(ids.map((id) => strapi.getFood(h.db, id) ?? null))
    expect(phpAnswers.codes).toEqual(codes.map((c) => strapi.getByBarcode(h.db, c) ?? null))
  })

  it("open: the same status for the fixture; unavailable for missing, unreleased and wrong-schema files", () => {
    const variant = (name: string, sql: string) => {
      const p = join(dir, `${name}.sqlite`)
      copyFileSync(fixture, p)
      execFileSync("sqlite3", [p, sql])
      return p
    }
    const paths = [
      fixture,
      join(dir, "missing.sqlite"),
      variant("unreleased", "DELETE FROM meta WHERE key = 'release'"),
      variant("schema-2", "UPDATE meta SET value = '2' WHERE key = 'schema_version'"),
      variant("nutrition-2", `UPDATE meta SET value = '{"nutrition":{"schema_version":2}}' WHERE key = 'domains'`),
      resolve(STRAPI, "test", "fixtures", "oyl-data", "fixture.sql"), // not a database at all
    ]
    const got = php<Array<{ ok: boolean; status?: unknown; reason?: string }>>(
      `echo json_encode(array_map(function ($p) { $r = OylData::open($p); return $r['ok'] ? ['ok' => true, 'status' => $r['handle']['status']] : $r; }, $args));`,
      paths,
    )
    expect(got[0]).toEqual({ ok: true, status: h.status })
    for (const r of got.slice(1)) {
      expect(r.ok).toBe(false)
      expect(typeof r.reason).toBe("string")
    }
  })

  it("open is read-only: writes through the handle fail", () => {
    const res = php<{ threw: boolean }>(
      `$pdo = OylData::open($args)['handle']['pdo'];
       try { $pdo->exec("INSERT INTO meta VALUES ('x', 'y')"); echo json_encode(['threw' => false]); }
       catch (Throwable $e) { echo json_encode(['threw' => true]); }`,
      fixture,
    )
    expect(res.threw).toBe(true)
  })

  it("SUPPORTED_SCHEMA is strapi-oyl's and the pinned release's", () => {
    const env = readFileSync(resolve(REPO, "scripts", "oyl-data", "release.env"), "utf8")
    const pinned = Number(/^OYL_DATA_SCHEMA_VERSION=(\d+)$/m.exec(env)?.[1])
    expect(php(`echo json_encode(OylData::SUPPORTED_SCHEMA);`, null)).toEqual({ top: pinned, nutrition: pinned })
    expect(strapi.SUPPORTED_SCHEMA).toEqual({ top: pinned, nutrition: pinned })
  })
})

describe("wiring", () => {
  it("status is public; search, foods and barcodes sit behind StrapiJwtGuard", () => {
    const src = readFileSync(routes, "utf8")
    expect(src).toMatch(/^Route::get\('\/food-db\/status', \[FoodDbController::class, 'status'\]\);$/m)
    const guarded = /Route::middleware\(StrapiJwtGuard::class\)->group\(function \(\): void \{([\s\S]*?)\n\}\);/.exec(src)?.[1] ?? ""
    expect(guarded).toContain("Route::get('/food-db/search', [FoodDbController::class, 'search']);")
    expect(guarded).toContain("Route::get('/food-db/foods/{id}', [FoodDbController::class, 'findOne']);")
    expect(guarded).toContain("Route::get('/food-db/barcodes/{code}', [FoodDbController::class, 'barcode']);")
    expect(guarded).not.toContain("status")
  })

  it("the database path comes from config (survives config:cache), read by the controller", () => {
    expect(readFileSync(oylConfig, "utf8")).toContain("'data_sqlite' => env('OYL_DATA_SQLITE')")
    const src = readFileSync(controller, "utf8")
    expect(src).toContain("config('oyl.data_sqlite')")
    expect(src).toContain("OylData::open(")
    // one warning per reason per hour, not one per request
    expect(src).toContain("Cache::add(")
    expect(src).toContain("Log::warning(")
  })

  it("dev and the env example name OYL_DATA_SQLITE", () => {
    expect(readFileSync(resolve(PKG, "scripts", "dev.mjs"), "utf8")).toContain("OYL_DATA_SQLITE")
    expect(readFileSync(resolve(PKG, ".env.example"), "utf8")).toMatch(/^OYL_DATA_SQLITE=/m)
  })

  it.skipIf(!hasPhp())("lints", () => {
    for (const f of [oylData, oylFoodDb, controller, routes, oylConfig])
      expect(execFileSync("php", ["-l", f], { encoding: "utf8" })).toContain("No syntax errors")
  })
})
