# camis-php-oyl — production API (Laravel, camis-generated)

Laravel 12 app serving the same Strapi-shaped API as strapi-oyl **on the same database** (camis `storageLayout: "strapi"`; Strapi owns schema + roles; JWTs are shared), for DreamHost shared hosting. Details: `README.md`.

- Committed: `camis.config.json`, `camis.json` (imported from `../strapi-oyl`), `roles.json` (derived from `KINDS`), `overlay/` — the OYL rules strapi-oyl also hand-codes: `/bootstrap`, `/google/config`, `/access` (`app/Support/OylAdmins.php` + `config/oyl.php`), UPC, a new consumable without `visibility` stored `public` (Strapi's schema default; the column defaults to NULL = creator-only), money.minor as a number, `OylSerializeUpserts` (per-record MySQL `GET_LOCK` around `PUT /api/{collection}/{key}` — the generated upsert is check-then-insert; pushed onto the `api` group from `api-custom.php`), `OylOmitNulls` (unset fields absent, not `null`, under `data` — strapi-oyl strips them server-side; camis ≥ the 2026-11 pin answers Strapi's nulls, and a null nutrient fails the client's whole boot).
- Food search: `overlay/app/Support/OylData.php` (query-for-query port of strapi's `oyl-data.ts`) + `OylFoodDb.php` (status/headers/bodies, Strapi error envelope) + `FoodDbController` (`config('oyl.data_sqlite')`). `test/food-db.test.ts` runs it with plain `php` against strapi's goldens and fixture. Deploy fetches the pinned release on the host and flips `oyl-data/current` after the schema check (README "Food database"; `laravel/.env` needs `OYL_DATA_SQLITE`).
- `laravel/` is generated + git-ignored — never edit it. Links `@camis/cli` from sibling checkout `../../../camis`; CI pins `hynding/camis` via `CAMIS_REF` in `.github/workflows/deploy.yml`.
- `pnpm php-app run import` regenerates `camis.json` + `roles.json` (commit both; tests fail on drift). New models also go in `overlay/routes/api-custom.php`'s `$collections`/`$serializers` maps.
- `pnpm php-app build` (scaffold + camis build), `pnpm php-app dev` (port 1340 — never alongside `strapi-app develop`).

## Tests

- `pnpm php-app test` (IR + roles drift guards, overlay `php -l`, deploy/build/dev/e2e script guards); `pnpm php-app typecheck`.
- Acceptance: `E2E_BACKEND=php pnpm e2e` (boots strapi-oyl to create the DB, then PHP on it).

## Deploy

`.github/workflows/deploy.yml` deploys `master` on every push (gate: `pnpm test` + `pnpm typecheck`), api then www, via `scripts/dreamhost/publish-{www,api}.sh`. **Schema change ⇒ Strapi sync before pushing to master** (boot strapi-oyl against the target DB — see README "Schema sync"); otherwise `camis:strapi-schema-check` fails *after* the api upload and the new api runs against the old schema until synced and re-run.
