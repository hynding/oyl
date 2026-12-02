import path from 'path';

// The oyl-data food database (read-only; src/utils/oyl-data.ts). Fetched by `pnpm oyl-data:fetch`
// into <repo>/.cache/oyl-data — this file runs compiled from dist/config/, four levels below the
// repo root. Unset/absent/wrong schema = food search off (one warning), never a boot failure.
export default ({ env }) => ({
  sqlite: env(
    'OYL_DATA_SQLITE',
    path.join(__dirname, '..', '..', '..', '..', '.cache', 'oyl-data', 'current', 'oyl-data.sqlite'),
  ),
});
