import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { entitiesByKind } from "@oyl/all-of-oyl"
import {
  kindsKey,
  restPath,
  type ContentType,
  type Ir,
} from "../scripts/generate-roles.js"

const PKG = resolve(__dirname, "..")
const OVERLAY = resolve(PKG, "overlay")
const routes = resolve(OVERLAY, "routes/api-custom.php")
const product = resolve(
  OVERLAY,
  "app/Http/Controllers/Api/ConsumableProductApiController.php",
)
const money = resolve(OVERLAY, "app/Support/OylMoney.php")
const admins = resolve(OVERLAY, "app/Support/OylAdmins.php")
const oylConfig = resolve(OVERLAY, "config/oyl.php")
const txController = resolve(
  OVERLAY,
  "app/Http/Controllers/Api/TransactionApiController.php",
)
const budgetController = resolve(
  OVERLAY,
  "app/Http/Controllers/Api/BudgetApiController.php",
)
const profileController = resolve(
  OVERLAY,
  "app/Http/Controllers/Api/ProfileApiController.php",
)
const routineController = resolve(
  OVERLAY,
  "app/Http/Controllers/Api/WorkoutRoutineApiController.php",
)

const mealController = resolve(
  OVERLAY,
  "app/Http/Controllers/Api/MealTemplateApiController.php",
)

const foreignRowsTrait = resolve(OVERLAY, "app/Http/Controllers/Api/Concerns/RefusesForeignRowsAsNotFound.php")
const upsertLock = resolve(OVERLAY, "app/Http/Middleware/OylSerializeUpserts.php")
const catalogControllers = ["Consumable", "Activity", "ConsumableProduct"].map((m) =>
  resolve(OVERLAY, `app/Http/Controllers/Api/${m}ApiController.php`),
)

const hasPhp = (): boolean => {
  try {
    execFileSync("php", ["--version"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

/** The generated app carries composer's autoloader; it is git-ignored, so tests that need
 * a real `Illuminate\Http\JsonResponse` skip when `pnpm php-app build` has not been run. */
const autoload = resolve(PKG, "laravel", "vendor", "autoload.php")
const hasLaravel = (): boolean => existsSync(autoload)

const PERSONAL = new Set<string>(entitiesByKind("personal"))
const CATALOG = new Set<string>(entitiesByKind("catalog"))

const ownerRelation = (ct: ContentType, name: "owner" | "creator"): boolean =>
  ct.fields.some(
    (f) =>
      f.type === "relation" &&
      f.name === name &&
      f.relationKind === "manyToOne" &&
      f.target === "User",
  )
const isOwnedOrCreated = (ct: ContentType): boolean =>
  ownerRelation(ct, "owner") || ownerRelation(ct, "creator")

/**
 * Every non-builtin content type the /bootstrap endpoint must serve: any type with an
 * `owner`/`creator` manyToOne→User relation (personal write scope or catalog visibility).
 */
const backedTypes = (ir: Ir): ContentType[] =>
  ir.contentTypes.filter(
    (ct) => ct.builtin === undefined && isOwnedOrCreated(ct),
  )
const backedEntries = (ir: Ir): [path: string, model: string][] =>
  backedTypes(ir).map((ct) => [restPath(ct), ct.name])

/**
 * The relation the IR declares from a type to `User` — `owner` on a personal type, `creator`
 * on a catalog one. In the Strapi storage layout `record.ownerId`/`record.creatorId` resolve
 * through a belongsToMany accessor, so every read of them costs a query unless the relation is
 * eager-loaded; the generated `scoped()` loads exactly this relation, and /bootstrap must too.
 */
const userRelation = (ct: ContentType): string | undefined =>
  ct.fields.find(
    (f) =>
      f.type === "relation" &&
      f.target === "User" &&
      (f.relationKind === "manyToOne" || f.relationKind === "oneToOne"),
  )?.name

/** Pull the `$collections = [ ... ];` literal's `'path' => Model::class` entries. */
const collectionsLiteral = (src: string): Map<string, string> => {
  const m = src.match(/\$collections\s*=\s*\[([\s\S]*?)\n\s*\];/)
  if (!m) throw new Error("could not find a `$collections = [ ... ];` literal")
  const entries = new Map<string, string>()
  for (const em of m[1]!.matchAll(/'([\w-]+)'\s*=>\s*(\w+)::class/g)) {
    entries.set(em[1]!, em[2]!)
  }
  return entries
}

/** Pull the `$owners = [ ... ];` literal's `Model::class => 'relation'` entries. */
const ownersLiteral = (src: string): Map<string, string> => {
  const m = src.match(/\$owners\s*=\s*\[([\s\S]*?)\n\s*\];/)
  if (!m) throw new Error("could not find an `$owners = [ ... ];` literal")
  const entries = new Map<string, string>()
  for (const em of m[1]!.matchAll(/(\w+)::class\s*=>\s*'(\w+)'/g)) {
    entries.set(em[1]!, em[2]!)
  }
  return entries
}

const ir = JSON.parse(readFileSync(resolve(PKG, "camis.json"), "utf8")) as Ir

describe("overlay PHP", () => {
  it.skipIf(!hasPhp())("OylAdmins matches strapi-oyl's isAdminEmail on the same cases", async () => {
    const { isAdminEmail } = await import("../../strapi-oyl/src/utils/admins.js")
    const cases: Array<[string | null, string | null]> = [
      ["STEVE@example.com", "steve@example.com"],
      ["someone@example.com", "steve@example.com"],
      ["a@admin.test", "@admin.test"],
      ["a@sub.admin.test", "@admin.test"],
      ["a@notadmin.test", "@admin.test"],
      ["steve@example.com", null],
      [null, "steve@example.com"],
      ["", "@"],
      ["x@y.dev", " other@z.dev, ,X@Y.DEV "],
    ]
    const script = `require ${JSON.stringify(admins)}; echo json_encode(array_map(fn ($c) => App\\Support\\OylAdmins::isAdmin($c[0], $c[1]), json_decode($argv[1], true)));`
    const php = JSON.parse(execFileSync("php", ["-r", script, JSON.stringify(cases)], { encoding: "utf8" }))
    expect(php).toEqual(cases.map(([email, raw]) => isAdminEmail(email, raw)))
  })
  it("profiles are one per owner: writes under an unknown recordId land on the existing profile", () => {
    const src = readFileSync(profileController, "utf8")
    expect(src).toContain("extends Generated")
    expect(src).toMatch(/orderBy\('id'\)/)
    for (const fn of ["index", "store", "update"]) expect(src).toContain(`public function ${fn}(`)
  })
  it("workout routines: only admins publish to the library (same allowlist as /access)", () => {
    const src = readFileSync(routineController, "utf8")
    expect(src).toContain("extends Generated")
    expect(src).toContain("OylAdmins::isAdmin(")
    expect(src).toContain("config('oyl.admin_emails'")
  })
  it("meal templates: only admins publish to the library; non-creators get 404, never 403", () => {
    const src = readFileSync(mealController, "utf8")
    expect(src).toContain("extends Generated")
    expect(src).toContain("OylAdmins::isAdmin(")
    expect(src).toContain("meal_templates_creator_lnk")
    expect(src).toContain("abort(404)")
  })
  it("catalog writes to someone else's public row are 404 (Strapi parity), never the generated 403 that signs the client out", () => {
    expect(readFileSync(foreignRowsTrait, "utf8")).toContain("abort(404)")
    for (const f of catalogControllers) {
      const src = readFileSync(f, "utf8")
      expect(src, f).toContain("use RefusesForeignRowsAsNotFound;")
      expect(src, f).toContain("notFoundUnlessAllowed($request, $key, 'update')")
      expect(src, f).toContain("notFoundUnlessAllowed($request, $key, 'delete')")
    }
  })
  it("/access is JWT-guarded and reads the allowlist through config (survives config:cache)", () => {
    const src = readFileSync(routes, "utf8")
    expect(src).toMatch(/Route::middleware\(StrapiJwtGuard::class\)->get\('\/access'/)
    expect(src).toContain("config('oyl.admin_emails'")
    expect(readFileSync(oylConfig, "utf8")).toContain("env('OYL_ADMIN_EMAILS'")
  })
  describe("upserts are serialized per record (the generated PUT is check-then-insert)", () => {
    /** Run OylSerializeUpserts::run over scripted requests; returns the event log per request. */
    const runPhp = (cases: Array<{ method: string; path: string; acquired?: boolean; throws?: boolean }>) => {
      const script = `require ${JSON.stringify(upsertLock)};
        $out = [];
        foreach (json_decode($argv[1], true) as $c) {
          $log = [];
          try {
            $res = App\\Http\\Middleware\\OylSerializeUpserts::run($c['method'], $c['path'],
              function () use (&$log, $c) { $log[] = 'next'; if ($c['throws'] ?? false) throw new RuntimeException('boom'); return 'ok'; },
              function (string $name) use (&$log, $c) { $log[] = 'acquire:' . $name; return $c['acquired'] ?? true; },
              function (string $name) use (&$log) { $log[] = 'release:' . $name; },
              fn () => 'busy');
            $log[] = 'result:' . $res;
          } catch (RuntimeException $e) { $log[] = 'threw'; }
          $out[] = $log;
        }
        echo json_encode($out);`
      return JSON.parse(execFileSync("php", ["-r", script, JSON.stringify(cases)], { encoding: "utf8" })) as string[][]
    }
    const lockOf = (log: string[]) => log.find((e) => e.startsWith("acquire:"))?.slice("acquire:".length)

    it.skipIf(!hasPhp())("a PUT holds a per-record lock around the controller and releases it after", () => {
      const [log] = runPhp([{ method: "PUT", path: "api/plans/7d739a35-6f42-495e-a1f0-9e1138d4d095" }])
      const name = lockOf(log!)!
      expect(log).toEqual([`acquire:${name}`, "next", `release:${name}`, "result:ok"])
      expect(name.length).toBeLessThanOrEqual(64) // MySQL GET_LOCK name limit
    })
    it.skipIf(!hasPhp())("same record → same lock; another record or collection → another lock", () => {
      const logs = runPhp([
        { method: "PUT", path: "api/plans/a" },
        { method: "PUT", path: "api/plans/a" },
        { method: "PUT", path: "api/plans/b" },
        { method: "PUT", path: "api/notes/a" },
      ])
      const [a1, a2, b, notesA] = logs.map(lockOf)
      expect(a1).toBe(a2)
      expect(new Set([a1, b, notesA]).size).toBe(3)
    })
    it.skipIf(!hasPhp())("releases the lock when the controller throws", () => {
      const [log] = runPhp([{ method: "PUT", path: "api/plans/a", throws: true }])
      expect(log!.at(-2)).toMatch(/^release:/)
      expect(log!.at(-1)).toBe("threw")
    })
    it.skipIf(!hasPhp())("a lock it cannot get answers busy without running the controller (the outbox retries)", () => {
      const [log] = runPhp([{ method: "PUT", path: "api/plans/a", acquired: false }])
      expect(log).not.toContain("next")
      expect(log!.some((e) => e.startsWith("release:"))).toBe(false)
      expect(log!.at(-1)).toBe("result:busy")
    })
    it.skipIf(!hasPhp())("reads, creates, deletes and non-record paths pass straight through", () => {
      const logs = runPhp([
        { method: "GET", path: "api/plans/a" },
        { method: "POST", path: "api/plans" },
        { method: "DELETE", path: "api/plans/a" },
        { method: "PUT", path: "api/bootstrap" },
        { method: "PUT", path: "api/auth/local/register" },
      ])
      for (const log of logs) expect(log).toEqual(["next", "result:ok"])
    })
    it("is registered on the api group from the custom routes (bootstrap/app.php is generated)", () => {
      expect(readFileSync(routes, "utf8")).toMatch(/pushMiddlewareToGroup\('api', OylSerializeUpserts::class\)/)
    })
  })
  it.skipIf(!hasPhp())("lints", () => {
    for (const f of [routes, product, money, admins, oylConfig, txController, budgetController, profileController, routineController, mealController, foreignRowsTrait, upsertLock, ...catalogControllers])
      expect(execFileSync("php", ["-l", f], { encoding: "utf8" })).toContain(
        "No syntax errors",
      )
  })
  it("bootstrap's $collections is exactly every backed collection derived from camis.json — no missing entry, no stale one", () => {
    const src = readFileSync(routes, "utf8")
    const actual = collectionsLiteral(src)
    const expected = new Map(backedEntries(ir))
    expect(new Set(actual.keys()), "no stale/extra entries").toEqual(
      new Set(expected.keys()),
    )
    for (const [path, model] of expected) {
      expect(actual.get(path), path).toBe(model)
    }
    // Cross-check: every backed type is registered in @oyl/all-of-oyl's KINDS as the kind
    // matching its relation (owner → personal, creator → catalog) — the same classification
    // generate-roles.ts relies on for roles.json.
    for (const ct of backedTypes(ir)) {
      const key = kindsKey(ct)
      const kind = ownerRelation(ct, "owner") ? "personal" : "catalog"
      expect(
        kind === "personal" ? PERSONAL : CATALOG,
        `${ct.name} (${key})`,
      ).toContain(key)
    }
    // …and every one of them is eager-loaded on the relation the per-row `can('view')` reads,
    // so /bootstrap keeps the generated index()'s cost model instead of one query per row.
    const owners = ownersLiteral(src)
    expect(
      new Set(owners.keys()),
      "an $owners entry for every $collections model",
    ).toEqual(new Set(actual.values()))
    for (const ct of backedTypes(ir)) {
      expect(owners.get(ct.name), `${ct.name} eager-load relation`).toBe(
        userRelation(ct),
      )
    }
    expect(src).toContain("->with([$owners[$model]])")
    expect(src).toContain(
      "Route::middleware(StrapiJwtGuard::class)->get('/bootstrap'",
    )
    expect(src).not.toContain("auth:sanctum")
    expect(src).toContain("use App\\Http\\Middleware\\StrapiJwtGuard;")
    expect(src).toContain(
      "StrapiComponents::load($rows, $model::COMPONENT_MAP);",
    )
    expect(src).toContain("Route::get('/google/config'")
  })
  it("the guard bites: an owned content type absent from $collections fails the comparison", () => {
    const src = readFileSync(routes, "utf8")
    const actual = collectionsLiteral(src)
    const rogueIr: Ir = {
      ...ir,
      contentTypes: [
        ...ir.contentTypes,
        {
          name: "Widget",
          kind: "collection",
          names: { plural: "Widgets" },
          fields: [
            {
              type: "relation",
              name: "owner",
              relationKind: "manyToOne",
              target: "User",
            },
          ],
        },
      ],
    }
    const expectedWithRogue = new Map(backedEntries(rogueIr))
    expect(expectedWithRogue.has("widgets")).toBe(true)
    expect(() =>
      expect(new Set(actual.keys())).toEqual(new Set(expectedWithRogue.keys())),
    ).toThrow()
  })
  it("the product override extends the generated base and handles upc", () => {
    const src = readFileSync(product, "utf8")
    expect(src).toContain("extends Generated")
    expect(src).toContain("where('upc', $upc)")
    expect(src).toContain("parent::store(")
    expect(src).toContain("parent::update(")
    expect(src).toContain("'visibility' => 'public'")
    expect(src).toContain(
      "ConsumableProductSerializer::toWire($existing)], 200)",
    )
  })
})

/**
 * strapi-oyl coerces `finance.money`'s `minor` (a Strapi `biginteger`) from the wire string
 * Strapi renders to a JS number, because the domain decoder (`Money.fromJSON`) only accepts a
 * number — see apps/strapi-oyl/src/utils/finance-money.ts. camis emits the stock-Strapi string,
 * so the overlay has to mirror that OYL-specific coercion here.
 */
describe("money minor is a JSON number (mirrors strapi-oyl sanitizeMoney)", () => {
  const php = (code: string): string =>
    execFileSync("php", ["-r", `require '${money}'; ${code}`], {
      encoding: "utf8",
    })

  it.skipIf(!hasPhp())("coerces a biginteger wire string to a number", () => {
    const out = php(
      `echo json_encode(\\App\\Support\\OylMoney::inWire(['recordId' => 'tx-1', 'amount' => ['minor' => '1234', 'currency' => 'USD', 'exponent' => 2]], 'amount'));`,
    )
    expect(JSON.parse(out)).toEqual({
      recordId: "tx-1",
      amount: { minor: 1234, currency: "USD", exponent: 2 },
    })
  })

  it.skipIf(!hasPhp())("leaves a row without that component untouched", () => {
    const out = php(
      `echo json_encode(\\App\\Support\\OylMoney::inWire(['recordId' => 'tx-1'], 'amount'));`,
    )
    expect(JSON.parse(out)).toEqual({ recordId: "tx-1" })
  })

  it.skipIf(!hasPhp())("leaves a non-numeric minor alone", () => {
    const out = php(
      `echo json_encode(\\App\\Support\\OylMoney::inWire(['amount' => ['minor' => 'nope']], 'amount'));`,
    )
    expect(JSON.parse(out)).toEqual({ amount: { minor: "nope" } })
  })

  it.skipIf(!hasPhp())("rewrites every row of a list body", () => {
    const out = php(
      `echo json_encode(\\App\\Support\\OylMoney::inBody(['data' => [['recordId' => 'tx-1', 'amount' => ['minor' => '10']], ['recordId' => 'tx-2', 'amount' => ['minor' => '20']]]], 'amount'));`,
    )
    expect(JSON.parse(out)).toEqual({
      data: [
        { recordId: "tx-1", amount: { minor: 10 } },
        { recordId: "tx-2", amount: { minor: 20 } },
      ],
    })
  })

  it.skipIf(!hasPhp())("rewrites a single-row body", () => {
    const out = php(
      `echo json_encode(\\App\\Support\\OylMoney::inBody(['data' => ['recordId' => 'tx-1', 'amount' => ['minor' => '1234']]], 'amount'));`,
    )
    expect(JSON.parse(out)).toEqual({
      data: { recordId: "tx-1", amount: { minor: 1234 } },
    })
  })

  it.skipIf(!hasPhp())(
    "leaves a body whose data is not an array untouched",
    () => {
      const nulled = php(
        `echo json_encode(\\App\\Support\\OylMoney::inBody(['data' => null, 'meta' => []], 'amount'));`,
      )
      expect(JSON.parse(nulled)).toEqual({ data: null, meta: [] })
      const dataless = php(
        `echo json_encode(\\App\\Support\\OylMoney::inBody(['error' => ['status' => 404]], 'amount'));`,
      )
      expect(JSON.parse(dataless)).toEqual({ error: { status: 404 } })
    },
  )

  it.skipIf(!hasPhp() || !hasLaravel())(
    "inResponse rewrites data without flattening an empty JSON object elsewhere in the body",
    () => {
      const out = execFileSync(
        "php",
        [
          "-r",
          `require '${autoload}'; require '${money}'; ` +
            `$r = new Illuminate\\Http\\JsonResponse(json_decode('{"data":{"recordId":"tx-1","amount":{"minor":"1234"}},"meta":{}}')); ` +
            `echo \\App\\Support\\OylMoney::inResponse($r, 'amount')->getContent();`,
        ],
        { encoding: "utf8" },
      )
      expect(out).toContain('"minor":1234')
      // `"meta": {}` must stay an object: a whole-body getData(true)/setData round-trip
      // renders it as `[]`, which is not what Strapi answers.
      expect(out).toContain('"meta":{}')
      expect(out).not.toContain('"meta":[]')
    },
  )

  it("both money-bearing controllers coerce their component on the way out", () => {
    const tx = readFileSync(txController, "utf8")
    expect(tx).toContain("extends Generated")
    expect(tx).toContain("OylMoney::inResponse(")
    expect(tx).toContain("'amount'")
    for (const m of ["index", "show", "store", "update"])
      expect(tx, m).toContain(`parent::${m}(`)

    const budget = readFileSync(budgetController, "utf8")
    expect(budget).toContain("extends Generated")
    expect(budget).toContain("OylMoney::inResponse(")
    expect(budget).toContain("'limit'")
    for (const m of ["index", "show", "store", "update"])
      expect(budget, m).toContain(`parent::${m}(`)
  })

  it("the /bootstrap route coerces both money components too", () => {
    const src = readFileSync(routes, "utf8")
    expect(src).toContain("use App\\Support\\OylMoney;")
    expect(src).toContain("Transaction::class => 'amount'")
    expect(src).toContain("Budget::class => 'limit'")
    expect(src).toContain("OylMoney::inWire(")
  })
})

describe("unset fields are absent on the wire (mirrors strapi-oyl stripNulls / sanitizeFacts)", () => {
  const omitNulls = resolve(OVERLAY, "app/Http/Middleware/OylOmitNulls.php")
  /** OylOmitNulls::body over a JSON body, decoded as Laravel's JsonResponse::getData() does. */
  const omit = (body: unknown): unknown =>
    JSON.parse(
      execFileSync(
        "php",
        ["-r", `require ${JSON.stringify(omitNulls)}; echo json_encode(App\\Http\\Middleware\\OylOmitNulls::body(json_decode($argv[1])));`, JSON.stringify(body)],
        { encoding: "utf8" },
      ),
    )

  it.skipIf(!hasPhp())("drops a null column from a row and from the components inside it", () => {
    expect(
      omit({
        data: {
          recordId: "c-1",
          note: null,
          facts: { id: 1, calories: 90, transFat: null, servingSize: { id: 1, amount: 15, household: null }, additional: [{ id: 1, slug: "iron", amount: null }] },
        },
        meta: {},
      }),
    ).toEqual({
      data: { recordId: "c-1", facts: { id: 1, calories: 90, servingSize: { id: 1, amount: 15 }, additional: [{ id: 1, slug: "iron" }] } },
      meta: {},
    })
  })

  it.skipIf(!hasPhp())("drops nulls in every row of a list and of the /bootstrap map; keeps 0, '', false and []", () => {
    expect(
      omit({ data: { notes: [{ recordId: "n-1", tags: null, text: "" }], goals: [{ recordId: "g-1", paused: false, target: 0, steps: [] }] } }),
    ).toEqual({ data: { notes: [{ recordId: "n-1", text: "" }], goals: [{ recordId: "g-1", paused: false, target: 0, steps: [] }] } })
  })

  it.skipIf(!hasPhp())("leaves an error envelope and an empty object as they are", () => {
    expect(omit({ data: null, error: { status: 404, name: "NotFoundError", message: "Not Found", details: {} } })).toEqual({
      data: null,
      error: { status: 404, name: "NotFoundError", message: "Not Found", details: {} },
    })
    // `{}` stays an object on the wire, not `[]`.
    expect(
      execFileSync(
        "php",
        ["-r", `require ${JSON.stringify(omitNulls)}; echo json_encode(App\\Http\\Middleware\\OylOmitNulls::body(json_decode('{"data":{"a":null},"meta":{}}')));`],
        { encoding: "utf8" },
      ),
    ).toBe('{"data":{},"meta":{}}')
  })

  it.skipIf(!hasPhp())("applies to the API's reads and writes, not to /food-db (held to strapi's goldens as they are)", () => {
    const applies = (path: string): boolean =>
      execFileSync(
        "php",
        ["-r", `require ${JSON.stringify(omitNulls)}; echo App\\Http\\Middleware\\OylOmitNulls::appliesTo($argv[1]) ? 'yes' : 'no';`, path],
        { encoding: "utf8" },
      ) === "yes"
    expect(applies("api/bootstrap")).toBe(true)
    expect(applies("api/consumables")).toBe(true)
    expect(applies("api/notes/7d739a35")).toBe(true)
    expect(applies("api/food-db/search")).toBe(false)
    expect(applies("api/food-db/foods/12")).toBe(false)
  })

  it("is registered on the api group from the custom routes, and lints", () => {
    expect(readFileSync(routes, "utf8")).toMatch(/pushMiddlewareToGroup\('api', OylOmitNulls::class\)/)
    if (hasPhp()) expect(execFileSync("php", ["-l", omitNulls], { encoding: "utf8" })).toContain("No syntax errors")
  })
})
