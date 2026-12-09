# Outbox cross-tab race — duplicate rows that blanked every screen

Date: 2026-12-01 · Status: fixed on `fix/outbox-cross-tab-race`

## Incident

Right after the daily-tracking deploy (#22–#25), a planner task saved on hynding.org showed
up as **two rows with the same `recordId`**. The starter-library publish double-wrote too
(5 routines, 4 meals, 7 foods). On the next boot `Planner.add` threw `DUPLICATE_ID` inside
`dataState.refresh()`, the whole refresh failed, and every screen showed "Couldn't reach the
backend" with no data. Production was repaired by hand: a backup, then deleting the duplicate
rows (keeping the lowest id per `record_id`).

## Cause (three layers, each necessary)

1. **Client — two tabs drain one outbox.** The outbox lives in localStorage, so every tab
   shares it, and `compose.ts` flushes on the `storage` event when another tab writes the
   outbox. Each tab's `createFlusher` has its own `draining` flag, so two tabs drain the same
   snapshot concurrently and PUT every op twice. SP5d2 (June 2026) had solved this with a Web
   Locks `oyl-flush` mutex in the old sync engine; `2c1a15b` retired that engine and the lock
   wiring went with it (`createBrowserLock` survived, unused).
2. **Server — upsert is check-then-insert.** The camis-generated `update()` looks the
   `recordId` up and inserts if missing; Strapi's schema puts no unique index on `record_id`.
   Two concurrent PUTs for a new record both miss the check and both insert.
3. **Client — one duplicate row fails the boot.** `Planner.add` / `Journal.add` throw on a
   duplicate id, and their stores' `hydrate()` called them unguarded.

## Fix

1. `createFlusher(outbox, api, connectivity, lock?)` runs each drain inside
   `lock.runExclusive('oyl-flush', …)`; `makeRepositories` takes `lock`, and stencil-oyl's
   boot passes `createBrowserLock(win)` (Web Locks; passthrough where absent). A tab that
   waited re-reads the outbox and finds the other tab's acked ops gone.
2. `overlay/app/Http/Middleware/OylSerializeUpserts.php` wraps `PUT /api/{collection}/{key}`
   in a MySQL `GET_LOCK('oyl-upsert:'.md5(path/key), 10)` (503 if not granted — the outbox
   retries). It is pushed onto the `api` group from `routes/api-custom.php`, because
   `bootstrap/app.php` is generated. Passes through on SQLite. Verified `GET_LOCK` on
   production MySQL 8.4.
3. Planner and journal `hydrate()` skip an id they already hold (first row wins).

Not done: a unique index on `record_id` (Strapi owns the schema and would drop an index it
does not declare), and the same lock in strapi-oyl's controllers (dev/e2e only, not
production).

## Tests

- all-of: two flushers over one shared outbox send each op twice without a lock, once with it;
  no lock request offline; planner/journal hydrate survive a repeated row.
- stencil unit: boot drains under `oyl-flush` when `navigator.locks` exists.
- camis overlay: lock protocol (acquire/next/release, release on throw, busy without running
  the controller, pass-through for non-PUT and non-record paths), registration on the api group.
- e2e `sync.spec.ts`: two tabs in one context, one task → exactly one PUT and one row
  (fails without the boot wiring: two identical PUTs).
