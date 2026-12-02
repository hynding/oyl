# @oyl/e2e-oyl

Browser end-to-end suite for the whole OYL stack: the real app (`apps/stencil-oyl`'s
production `www/` build) served by `http-server`, driving the real `apps/strapi-oyl` backend
(fresh SQLite DB per server start). Playwright, desktop + mobile projects.

```bash
pnpm e2e                 # from the repo root — full suite, both projects
pnpm --filter @oyl/e2e-oyl e2e -- --project=desktop tests/journal.spec.ts
pnpm --filter @oyl/e2e-oyl e2e:ui     # interactive runner
pnpm --filter @oyl/e2e-oyl report     # open the last HTML report
```

`E2E_BACKEND=php pnpm e2e` runs the identical suite against the camis-generated PHP backend
(`apps/camis-php-oyl`, built with `pnpm php-app build`). It is the Strapi-compatibility gate
for that backend; `google-auth.spec.ts` is skipped there because Google OAuth stays on Strapi.

All servers auto-start on dedicated ports (app `:8043`, backend `:1341`, fake Google `:1342`
— never collides with native dev on 3344/1340) and are reused across runs for fast iteration. Reuse is by port
alone, so when switching between the two backends kill whatever holds `:1341` first — Playwright
would otherwise silently run the suite against the backend you just switched away from. The backend
boot script rebuilds `strapi dist/` only when missing; after changing strapi `src/`, run
`pnpm strapi-app build` and restart (kill the process on :1341, the next run reboots it).
The app webServer runs `pnpm stencil build` (all-of-oyl + ui-oyl + the app) on a cold start —
after changing any of those, kill the process on :8043 so the next run rebuilds.

**Food database:** both backends serve `/api/food-db/*` from the six-food oyl-data fixture
(`apps/strapi-oyl/test/fixtures/oyl-data`), rebuilt at every backend start by
`scripts/oyl-data-fixture.mjs` (`meta.release = 'fixture'`). An `OYL_DATA_SQLITE` already in
the environment wins, so the suite can also be pointed at a real release.

## Conventions (read before adding tests)

- **Every new screen or feature gets a spec file here.** UI-facing changes extend the
  matching spec. This suite is part of the Definition of Done.
- **Hygiene is automatic**: an auto-fixture fails ANY test on console errors/warnings,
  uncaught page errors, failed requests, or 4xx/5xx responses. Negative-path tests must
  declare expected noise via `hygiene.allow(/pattern/)` — that's documentation, not a
  workaround. Console-message patterns match the message text plus its source URL.
- **Per-test users**: the `user` fixture registers a fresh backend account per test
  (`signIn(path)` boots the page signed-in as that user). Personal data is therefore
  isolated; the CATALOG (consumables/activities/products) is shared across tests — always
  assert with unique names, never counts. Food-search copies dedupe onto other tests' copies,
  and since copies have ids derived from the food, a test that copies a food the other project
  also copies can lose the race: its consumable PUT is refused as someone else's row (a 404 the
  outbox settles). Declare it with `allowCopyRace(hygiene)` (`food-search.spec.ts`).
- **Admins**: the `user` fixture is a plain user; `test.use({ admin: true })` registers it on
  the backends' `OYL_ADMIN_EMAILS` allowlist (`@admin.example.com`, set in
  `scripts/start-backend.mjs` / `start-php-backend.mjs`). The Status screen is
  admin-only — a spec that opens `/status` needs it; a plain user lands on `/journal` instead.
- **Backed vs unbacked**: server-backed are notes, consumptions, accounts, transactions,
  budgets, measurements, activity-sessions, goals, plans and the profile (`users`), plus the
  catalogs (activities, workout routines, consumables, consumable products, meal templates)
  — `BACKED`/`CATALOG_BACKED` in `packages/all-of-oyl/src/client/storage/bootstrap.ts`.
  Assert persistence across `page.reload()` ONLY for those (use `awaitOutboxDrained(page)`
  first). Projects, day plans and the vault are in-session only until they gain backends —
  when they do, add round-trip tests.
- **Both projects run every spec**: desktop (1280×800) and mobile (Pixel 7). Guard
  mobile-only assertions with `test.skip(!isMobile, ...)`. Playwright CSS pierces the
  app's open shadow roots — selectors reach into the primitives: `ui-field[name=…] input`,
  `ui-select[name=…] select`, `ui-button[data-act=…] button`. Text on a shadow host needs
  `deepText()` (Playwright's `textContent` stops at shadow roots), and a `deepText` read right
  after a `toHaveCount` must `expect.poll` (the host exists before its shadow root renders).
- Shared helpers live in `tests/lib.ts` (`navTo`, `addNote`, `addTask`, `addExpense`, `addGoal`,
  `searchFood`/`foodRow`/`pickFood`, `deepText`, …) and `lib/actions.ts` (`inlineConfirm`, `awaitOutboxDrained`, `primeLocalMode`,
  `deepActiveElement`).
- `status.spec.ts` covers the account demo-seed journeys (Status → Load demo data, and
  `?seed`); they drain ~280 writes, so they use `awaitOutboxDrained(page, 120_000)` and a
  raised per-test timeout. Seeded ids are re-minted per account, so they are parallel-safe.
- `google-auth.spec.ts` drives the fake-Google fixture through the real backend; the e2e
  backend's `APP_URL` is this app's origin, so the OAuth callback lands back here.
