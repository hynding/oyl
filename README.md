# OYL — Organize Your Life

A personal productivity stack for tracking daily activities, goals, and nutrition. pnpm workspace monorepo.

## Members

- **`@oyl/all-of-oyl`** (`packages/all-of-oyl`) — shared zero-dependency TypeScript domain core (`src/`: journal, planner, nutrition, fitness, finance, vault, goals, insights, sharing) plus the shared client layer (`/client`: signals, stores, the boot read and the write outbox). The single source of truth.
- **`@oyl/ui-oyl`** (`packages/ui-oyl`) — domain-agnostic Stencil component library: design tokens, the eight themes and the `ui-*` primitives.
- **`@oyl/stencil-oyl`** (`apps/stencil-oyl`) — the web app: a Stencil shell + screens composed from `ui-oyl` and the shared client layer; online-first, account-required; deployed to the production host.
- **`@oyl/strapi-oyl-app`** (`apps/strapi-oyl`) — the Strapi 5 backend; it owns the database schema and roles (and serves `pnpm dev` locally).
- **`@oyl/camis-php-oyl`** (`apps/camis-php-oyl`) — the same API as `strapi-oyl` on the same database, generated as a Laravel app by [camis](https://github.com/hynding/camis) — the production API on the production host.
- **`@oyl/e2e-oyl`** (`apps/e2e-oyl`) — Playwright browser suite driving the real app against the real backend.
- **`@oyl/ocari-oyl`** (`packages/ocari-oyl`) — receipt/document image parsing CLI (OCR + local LLM).
- **`@oyl/vanilla-oyl`** (`apps/vanilla-oyl`) — the original zero-dependency vanilla-JS app, **frozen legacy** since the Stencil cutover: still runs and is unit-tested, kept for reference (`apps/vanilla-oyl/README.md`).

> The earlier React/Next/Storybook/Strapi/Playwright stack was removed on 2026-06-16 and is preserved on branch `legacy/2026-06-16`.

## Quick start

```bash
pnpm install

# Run the full stack natively: backend on :1340 + app on :3344 (health-gated, one Ctrl-C)
pnpm dev
#   app         http://localhost:3344   (register an account at /register)
#   api         http://localhost:1340/api

# Or in Docker (postgres + backend + app)
docker compose up -d --build postgres strapi-app stencil
#   stencil     http://localhost:3344
#   strapi-app  http://localhost:3340

# Individual pieces
pnpm strapi-app develop   # backend alone, http://localhost:1340
pnpm stencil dev          # app alone (builds all-of-oyl + ui-oyl first), http://localhost:3344
pnpm all-of test          # shared lib tests
pnpm e2e                  # Playwright browser suite (servers auto-start)
pnpm vanilla dev          # the legacy vanilla-JS app, http://localhost:8041 (backend on :1340)
```

**Food search** (Nutrition → Search foods) needs the food database: run `pnpm oyl-data:fetch` once (it downloads the pinned [oyl-data](https://github.com/hynding/oyl-data) release into `.cache/oyl-data/`, about 84 MB). Without it the app works as before, with no search option.

Natively the app boots against `http://localhost:1340/api` with no configuration. In Docker the backend is published on 3340, so go to **Status → Connection**, set `http://localhost:3340/api`, **Apply & reload**, then sign in.

See [`CLAUDE.md`](CLAUDE.md) for the full port map, per-package test/typecheck commands, and project conventions, and [`CONTRIBUTING.md`](CONTRIBUTING.md) for development practices (Definition of Done, testing, workflow, git).

## Third-party data

Food search copies foods from the [oyl-data](https://github.com/hynding/oyl-data) database, which is built from:

- **Open Food Facts** — Contains data from Open Food Facts (https://openfoodfacts.org), ODbL 1.0. Product data © Open Food Facts contributors under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/); the derived database is offered under ODbL by oyl-data (see its `LICENSE-DATA.md`).
- **USDA FoodData Central** — Source: USDA FoodData Central (https://fdc.nal.usda.gov). Public domain.

The app shows the same attribution under its search results, with a link to the release in use, and labels each copied catalog item with its source.

## License

See [`LICENSE.md`](LICENSE.md).
