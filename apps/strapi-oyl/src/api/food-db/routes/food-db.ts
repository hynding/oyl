/**
 * The oyl-data food database (read-only, no content-type). `status` is granted to the public AND
 * authenticated roles (src/index.ts); search/findOne/barcode need a JWT. camis-php-oyl's overlay
 * serves the same paths, status codes and bodies (test/fixtures/oyl-data/golden).
 */
export default {
  routes: [
    { method: 'GET', path: '/food-db/status', handler: 'food-db.status', config: { policies: [] } },
    { method: 'GET', path: '/food-db/search', handler: 'food-db.search', config: { policies: [] } },
    { method: 'GET', path: '/food-db/foods/:id', handler: 'food-db.findOne', config: { policies: [] } },
    { method: 'GET', path: '/food-db/barcodes/:code', handler: 'food-db.barcode', config: { policies: [] } },
  ],
}
