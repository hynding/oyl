# camis-php-oyl — production API (Laravel, camis-generated)

Laravel 12 app serving the same Strapi-shaped API as strapi-oyl **on the same database** (camis `storageLayout: "strapi"`; Strapi owns schema + roles; JWTs are shared), for shared hosting. Details: `README.md`.

- Committed: `camis.config.json`, `camis.json` (imported from `../strapi-oyl`), `roles.json` (derived from `KINDS`), `overlay/` — the OYL rules strapi-oyl also hand-codes: `/bootstrap`, `/google/config`, `/access` (`app/Support/OylAdmins.php` + `config/oyl.php`), UPC, money.minor as a number, `OylOmitNulls` (unset fields absent, not `null`, under `data` — strapi-oyl strips them server-side; camis ≥ the 2026-11 pin answers Strapi's nulls, and a null nutrient fails the client's whole boot; pushed onto the `api` group from `api-custom.php`). camis itself applies schema defaults (a new consumable's `visibility: public`) and serializes upsert PUTs per key (`StrapiUpserts`, a cache lock — needs `CACHE_STORE=file` or another shared store on the host).
- Food search: `overlay/app/Support/OylData.php` (query-for-query port of strapi's `oyl-data.ts`) + `OylFoodDb.php` (status/headers/bodies, Strapi error envelope) + `FoodDbController` (`config('oyl.data_sqlite')`). `test/food-db.test.ts` runs it with plain `php` against strapi's goldens and fixture. Deploy fetches the pinned release on the host and flips `oyl-data/current` after the schema check (README "Food database"; `laravel/.env` needs `OYL_DATA_SQLITE`).
- `laravel/` is generated + git-ignored — never edit it. Links `@camis/cli` from sibling checkout `../../../camis`; CI pins `hynding/camis` via `CAMIS_REF` in `.github/workflows/deploy.yml`.
- `pnpm php-app run import` regenerates `camis.json` + `roles.json` (commit both; tests fail on drift). New models also go in `overlay/routes/api-custom.php`'s `$collections`/`$serializers` maps.
- `pnpm php-app build` (scaffold + camis build), `pnpm php-app dev` (port 1340 — never alongside `strapi-app develop`).

## Tests

- `pnpm php-app test` (IR + roles drift guards, overlay `php -l`, deploy/build/dev/e2e script guards, and a repo-wide guard that no tracked path or file names the hosting provider — keep provider specifics in the private ops notes); `pnpm php-app typecheck`.
- Acceptance: `E2E_BACKEND=php pnpm e2e` (boots strapi-oyl to create the DB, then PHP on it).

## Deploy

`.github/workflows/deploy.yml` deploys www from `master` on every push (gate: `pnpm test` + `pnpm typecheck`) via `scripts/deploy/publish-www.sh`. The api is not deployed from this repo: a separate deploy repository builds this package at a pinned commit and ships it. **Schema change ⇒ Strapi sync before the api deploy** (boot strapi-oyl against the target DB — see README "Schema sync"); otherwise `camis:strapi-schema-check` stops the api deploy before the new code goes live.
