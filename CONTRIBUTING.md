# Contributing to OYL

Thanks for working on OYL. This guide is the human-facing companion to
[`CLAUDE.md`](CLAUDE.md) — which is the canonical, machine-loaded source of project
conventions (read by AI coding sessions every time). When the two overlap, `CLAUDE.md`
wins; keep them in sync.

## The shape of the repo

A pnpm workspace monorepo (full member table in `CLAUDE.md`):

- **`@oyl/all-of-oyl`** (`packages/all-of-oyl/src`) — the zero-dependency TypeScript
  domain core plus the shared client layer (`/client`). The **single source of truth**
  for all shared logic.
- **`@oyl/ui-oyl`** (`packages/ui-oyl`) — the domain-agnostic Stencil component library
  (tokens, themes, `ui-*` primitives).
- **`@oyl/stencil-oyl`** (`apps/stencil-oyl`) — the app: a Stencil shell + screens;
  online-first, account-required; what production serves.
- **`@oyl/strapi-oyl-app`** (`apps/strapi-oyl`) — the Strapi 5 backend; it **owns the
  database schema and roles**. **`@oyl/camis-php-oyl`** (`apps/camis-php-oyl`) serves the
  same API on the same database as a generated Laravel app — that is **the production API**
  on the production host.
- **`@oyl/e2e-oyl`** (`apps/e2e-oyl`) — the Playwright browser suite, run against both backends.
- **`@oyl/ocari-oyl`** (`packages/ocari-oyl`) — a receipt-parsing CLI (OCR + local LLM); no UI or API.
- **`@oyl/vanilla-oyl`** (`apps/vanilla-oyl`) — the original vanilla-JS app, frozen legacy:
  still builds, runs and is unit-tested in CI, but no new features land there.

(The earlier React/Next/Storybook/Strapi/Playwright stack was removed on 2026-06-16 and
lives on branch `legacy/2026-06-16`.)

## Setup

```bash
pnpm install          # Node per package.json "engines"; pnpm via corepack
pnpm all-of test      # sanity-check the shared lib
pnpm oyl-data:fetch   # optional: the food database for Nutrition → Search foods (~84 MB)
```

camis-php-oyl additionally needs PHP 8.3+, composer, and the camis repo checked out beside
this one (`apps/camis-php-oyl/README.md`).

Common dev loops (see `CLAUDE.md` → Commands for the full list and port map):

```bash
pnpm dev                # backend on :1340 + the app on :3344, one Ctrl-C stops both
pnpm all-of test        # Vitest on the shared lib (src/)
pnpm ui test            # ui-oyl component specs
pnpm stencil test       # stencil-oyl specs (builds all-of-oyl + ui-oyl first)
pnpm strapi-app develop # Strapi backend on :1340
pnpm e2e --workers=4    # Playwright against the real app + backend (auto-started)
E2E_BACKEND=php pnpm e2e --workers=4   # the same suite against the PHP backend
pnpm php-app test       # camis-php-oyl: generator drift, overlay lint, deploy-script guards
pnpm vanilla dev|test   # the legacy vanilla-JS app on :8041
```

## Definition of Done

The per-package table in `CLAUDE.md` → "Definition of Done" is canonical. In short, a change
is done when, for every package it touches:

- **Tests pass.** `pnpm --filter <pkg> test`.
- **Typecheck passes.** `pnpm --filter <pkg> exec tsc --noEmit` (or the package's
  `typecheck` script).
- **For `all-of-oyl`:** also `pnpm all-of build` (the DOM-safety gate — the browser
  build has no DOM lib) and, when touching `src/`, the strict `pnpm all-of typecheck:src`.
- **For `strapi-oyl-app`:** `pnpm strapi-app build` then `pnpm --filter @oyl/strapi-oyl-app test`
  (the boot harness runs from `dist/`, so build first).
- **For `camis-php-oyl`:** `pnpm php-app test` and `pnpm php-app typecheck`.
- **UI-facing or API-facing changes:** `pnpm e2e` **and** `E2E_BACKEND=php pnpm e2e` green,
  and every new screen/feature gets (or extends) a spec in `apps/e2e-oyl/tests/`.

**Never commit on a red gate.** The root aggregates everything: `pnpm test`,
`pnpm lint`, `pnpm typecheck` (across `packages/*` and `apps/*`, `--if-present`).

## Testing

- **TDD:** write the failing test first, then the minimal code to pass, then commit.
- **Assert behavior, not internals.** For Web Components, assert via the component's
  own `shadowRoot`/props — not a parent's `textContent` (it won't pierce nested shadow
  roots).
- **No shortcuts to green.** Don't weaken a type or lint rule, and don't add throwaway
  markup (e.g. duplicate `sr-only` text) just to satisfy a test. Fix the cause.
- **The two backends must stay interchangeable.** The e2e suite runs unchanged against
  both; strapi-oyl's `test/parity.test.ts` keeps its schemas in step with the shared
  manifest; and where both hand-code an endpoint (e.g. `/api/food-db/*`), strapi-oyl writes
  golden response bodies that camis-php-oyl's tests are held to.

## Architecture rules

- **Shared logic lives only in `@oyl/all-of-oyl/src`** — never duplicated into an app.
- When you add a persistable type, **register it in `src/collections.ts`** so every app
  and the backend pick it up.
- `src/` is `"type": "module"` + NodeNext → all relative imports use explicit `.js`
  extensions. **Anything touching Web/DOM globals is injected via a minimal interface**
  (see `src/core/http-repository.ts`), never referenced directly — the browser build
  has no DOM lib and `pnpm all-of build` enforces it.
- **One API, two backends.** The client speaks Strapi-shaped REST through `ApiClient`
  (`GET /api/bootstrap` at boot, an outbox of `PUT /api/<collection>/<id>` upserts after).
  strapi-oyl owns the schema; anything one backend hand-codes, the other must match.
- Keep files small and single-responsibility.

## Workflow for non-trivial work

Brainstorm → write a **spec** (`docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`) →
write a **plan** (`docs/superpowers/plans/`) → implement with TDD → review → merge.
Specs and plans are the archive of *why* and are kept even after merge.

## Git & commits

- **Branch off `master`** for changes; the default branch stays releasable.
- Make **small, frequent, behavior-scoped commits**.
- Use a clear prefix: `feat` / `fix` / `refactor` / `chore` / `docs` / `test`.
- End AI-assisted commit messages with the `Co-Authored-By: Claude …` trailer.
- Don't push or open PRs unless that's the agreed step.
- **Every push to `master` deploys** (both the API and the app). A Strapi schema change needs
  the schema sync in `apps/camis-php-oyl/README.md` *before* the merge. For stacked PRs, see
  `CLAUDE.md` → Development practices.

## Where things live

- `CLAUDE.md` — canonical project conventions + port map + per-package gates.
- `apps/*/README.md`, `packages/*/README.md` and each package's `CLAUDE.md` — per-package
  detail (the root `CLAUDE.md` holds only what crosses packages).
- `docs/superpowers/{specs,plans}/` — design and implementation history.
- `TODO.md` — the working roadmap.
