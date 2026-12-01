<?php

declare(strict_types=1);

namespace App\Support;

use PDO;
use PDOStatement;
use RuntimeException;
use Throwable;

/**
 * Read-only access to the oyl-data food database — a port of apps/strapi-oyl/src/utils/oyl-data.ts
 * (plan 2026-11-10-oyl-data-food-search, D1/D2). Change both together: the SQL, its order and its
 * bm25 weights are identical, and test/food-db.test.ts compares this class to the TS answer for
 * answer. Plain PHP (no Laravel) so that comparison runs with `php` alone.
 *
 * Answers use oyl-data's own vocabulary (nutrient ids, per-100 g/ml values); OYL mapping lives in
 * @oyl/all-of-oyl. Empty maps are returned as objects so they encode as `{}`, like the TS side.
 */
final class OylData
{
    /** The oyl-data schema versions this code reads. Equal to OYL_DATA_SCHEMA_VERSION in scripts/oyl-data/release.env. */
    public const SUPPORTED_SCHEMA = ['top' => 1, 'nutrition' => 1];

    /** The four nutrients a search summary carries (`per100`). */
    private const SUMMARY_NUTRIENTS = ['energy', 'protein', 'carbohydrate', 'fat'];

    public const BARCODE = '/^\d{8,14}$/';

    private const CATEGORY = '/^[a-z][a-z0-9_]{0,63}$/';

    private const SUMMARY_COLUMNS = 'f.id, f.kind, f.name, f.brand, f.basis, f.serving_size, f.serving_unit, f.serving_description, f.source';

    // ------------------------------------------------------------ query parsing

    /**
     * The FTS5 MATCH expression for a typed query, or null when nothing searchable is left. Tokens
     * are letters/digits only (no FTS syntax can get through), at most 8, every one quoted, the last
     * a prefix. Matches name/brand/description, never ingredients.
     */
    public static function toMatchExpression(string $q): ?string
    {
        if (class_exists(\Normalizer::class)) {
            $normalized = \Normalizer::normalize($q, \Normalizer::FORM_KC);
            if (is_string($normalized)) {
                $q = $normalized;
            }
        }
        $tokens = preg_split('/[^\p{L}\p{N}]+/u', mb_strtolower($q, 'UTF-8'), -1, PREG_SPLIT_NO_EMPTY);
        $tokens = array_slice(is_array($tokens) ? $tokens : [], 0, 8);
        if ($tokens === []) {
            return null;
        }
        $last = count($tokens) - 1;
        $quoted = [];
        foreach ($tokens as $i => $t) {
            $quoted[] = $i === $last ? "\"{$t}\"*" : "\"{$t}\"";
        }

        return '{name brand description}: '.implode(' ', $quoted);
    }

    private static function intParam(mixed $raw, string $name, int $min, int $max, int $default): int|string
    {
        $error = "{$name} must be an integer {$min}–{$max}";
        if ($raw === null || $raw === '') {
            return $default;
        }
        if (! is_string($raw) && ! is_int($raw)) {
            return $error;
        }
        $s = trim((string) $raw);
        if (preg_match('/^\d+$/', $s) !== 1) {
            return $error;
        }
        $n = (int) $s;

        return $n >= $min && $n <= $max ? $n : $error;
    }

    /**
     * Validate `?q=&kind=&category=&page=&pageSize=` against the D2 caps.
     *
     * @param  array<string, mixed>  $query
     * @return array{ok: true, value: array{q: string, page: int, pageSize: int, kind?: string, category?: string}}|array{ok: false, error: string}
     */
    public static function parseSearchParams(array $query): array
    {
        $q = is_string($query['q'] ?? null) ? trim($query['q']) : null;
        if ($q === null || mb_strlen($q, 'UTF-8') < 2 || mb_strlen($q, 'UTF-8') > 100) {
            return ['ok' => false, 'error' => 'q must be 2–100 characters'];
        }
        $value = ['q' => $q, 'page' => 1, 'pageSize' => 20];

        $kind = $query['kind'] ?? null;
        if ($kind !== null && $kind !== '') {
            if ($kind !== 'product' && $kind !== 'generic') {
                return ['ok' => false, 'error' => 'kind must be product or generic'];
            }
            $value['kind'] = $kind;
        }
        $category = $query['category'] ?? null;
        if ($category !== null && $category !== '') {
            if (! is_string($category) || preg_match(self::CATEGORY, $category) !== 1) {
                return ['ok' => false, 'error' => 'category must be an oyl-data category id'];
            }
            $value['category'] = $category;
        }
        $page = self::intParam($query['page'] ?? null, 'page', 1, 10, 1);
        if (is_string($page)) {
            return ['ok' => false, 'error' => $page];
        }
        $pageSize = self::intParam($query['pageSize'] ?? null, 'pageSize', 1, 50, 20);
        if (is_string($pageSize)) {
            return ['ok' => false, 'error' => $pageSize];
        }
        $value['page'] = $page;
        $value['pageSize'] = $pageSize;

        return ['ok' => true, 'value' => $value];
    }

    // ------------------------------------------------------------ opening

    /**
     * Open the DB read-only and check it describes itself as a supported release. Never throws: an
     * absent, unreadable, unreleased or wrong-schema file is `['ok' => false, 'reason' => …]` (for
     * the log only; the status endpoint never says why).
     *
     * @return array{ok: true, handle: array{pdo: PDO, status: array<string, mixed>}}|array{ok: false, reason: string}
     */
    public static function open(string $path): array
    {
        try {
            if (! is_file($path)) {
                throw new RuntimeException('no such file');
            }
            // PHP 8.4+ names these on Pdo\Sqlite; the PDO:: spellings are deprecated there.
            $sqlite = class_exists('Pdo\Sqlite');
            $pdo = new PDO('sqlite:'.$path, null, null, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                ($sqlite ? constant('Pdo\Sqlite::ATTR_OPEN_FLAGS') : constant('PDO::SQLITE_ATTR_OPEN_FLAGS'))
                    => ($sqlite ? constant('Pdo\Sqlite::OPEN_READONLY') : constant('PDO::SQLITE_OPEN_READONLY')),
            ]);
            $pdo->exec('PRAGMA query_only = ON');

            $meta = [];
            foreach ($pdo->query('SELECT key, value FROM meta') ?: [] as $row) {
                $meta[$row['key']] = $row['value'];
            }
            $release = $meta['release'] ?? '';
            if ($release === '') {
                throw new RuntimeException('meta.release is missing (a local, unreleased build?)');
            }
            $top = $meta['schema_version'] ?? null;
            if (! is_numeric($top) || (int) $top != $top || (int) $top !== self::SUPPORTED_SCHEMA['top']) {
                throw new RuntimeException('meta.schema_version is '.var_export($top, true).', supported '.self::SUPPORTED_SCHEMA['top']);
            }
            $domains = json_decode((string) ($meta['domains'] ?? '{}'), true);
            $nutrition = is_array($domains) && is_array($domains['nutrition'] ?? null) ? $domains['nutrition'] : [];
            if (($nutrition['schema_version'] ?? null) !== self::SUPPORTED_SCHEMA['nutrition']) {
                throw new RuntimeException('meta.domains.nutrition.schema_version is '.var_export($nutrition['schema_version'] ?? null, true)
                    .', supported '.self::SUPPORTED_SCHEMA['nutrition']);
            }
            $pdo->query('SELECT food_id FROM foods_fts LIMIT 1'); // the FTS table is there and readable

            $status = ['available' => true, 'release' => $release];
            if (($meta['built_at'] ?? '') !== '') {
                $status['builtAt'] = $meta['built_at'];
            }
            $status['schemaVersion'] = (int) $top;
            $status['counts'] = [
                'products' => is_numeric($nutrition['products'] ?? null) ? (int) $nutrition['products'] : 0,
                'generic' => is_numeric($nutrition['generic'] ?? null) ? (int) $nutrition['generic'] : 0,
            ];

            return ['ok' => true, 'handle' => ['pdo' => $pdo, 'status' => $status]];
        } catch (Throwable $e) {
            return ['ok' => false, 'reason' => "{$path}: ".$e->getMessage()];
        }
    }

    // ------------------------------------------------------------ queries

    /** @param list<mixed> $params */
    private static function run(PDO $pdo, string $sql, array $params = []): PDOStatement
    {
        $stmt = $pdo->prepare($sql);
        foreach (array_values($params) as $i => $v) {
            $stmt->bindValue($i + 1, $v, is_int($v) ? PDO::PARAM_INT : PDO::PARAM_STR);
        }
        $stmt->execute();

        return $stmt;
    }

    /**
     * Summary fields in D2 order (id, kind, name, brand?, basis, serving?), without per100/source.
     *
     * @param  array<string, mixed>  $r
     * @return array<string, mixed>
     */
    private static function baseOf(array $r): array
    {
        $out = ['id' => $r['id'], 'kind' => $r['kind'], 'name' => $r['name']];
        if ($r['brand'] !== null && $r['brand'] !== '') {
            $out['brand'] = $r['brand'];
        }
        $out['basis'] = $r['basis'];
        if ($r['serving_size'] !== null && $r['serving_unit'] !== null && $r['serving_unit'] !== '') {
            $serving = ['size' => $r['serving_size'], 'unit' => $r['serving_unit']];
            if ($r['serving_description'] !== null && $r['serving_description'] !== '') {
                $serving['description'] = $r['serving_description'];
            }
            $out['serving'] = $serving;
        }

        return $out;
    }

    /** Barcode → food id: the raw scan, then its GTIN-14 form. */
    private static function resolveBarcode(PDO $pdo, string $code): ?string
    {
        if (preg_match(self::BARCODE, $code) !== 1) {
            return null;
        }
        foreach ([$code, str_pad($code, 14, '0', STR_PAD_LEFT)] as $form) {
            $id = self::run($pdo, 'SELECT food_id FROM food_barcodes WHERE barcode = ?', [$form])->fetchColumn();
            if (is_string($id)) {
                return $id;
            }
        }

        return null;
    }

    /**
     * `AND …` filters for kind/category (category matches itself and every descendant).
     *
     * @param  array<string, mixed>  $p
     * @return array{0: string, 1: list<mixed>}
     */
    private static function filters(array $p): array
    {
        $sql = '';
        $params = [];
        if (isset($p['kind'])) {
            $sql .= ' AND f.kind = ?';
            $params[] = $p['kind'];
        }
        if (isset($p['category'])) {
            $sql .= ' AND f.id IN (SELECT fc.food_id FROM food_categories fc WHERE fc.category_id IN ('
                .'WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT c.id FROM categories c JOIN tree t ON c.parent = t.id) SELECT id FROM tree))';
            $params[] = $p['category'];
        }

        return [$sql, $params];
    }

    /**
     * Search foods (see oyl-data.ts `search`). A barcode-shaped `q` resolves through food_barcodes;
     * otherwise FTS5 ranked by bm25 (name 10, brand 4, description 2, ingredients 0.5) then name length.
     *
     * @param  array{q: string, page: int, pageSize: int, kind?: string, category?: string}  $p
     * @return array{items: list<array<string, mixed>>, hasMore: bool}
     */
    public static function search(PDO $pdo, array $p): array
    {
        [$filterSql, $filterParams] = self::filters($p);
        $hasMore = false;
        if (preg_match(self::BARCODE, $p['q']) === 1) {
            $id = self::resolveBarcode($pdo, $p['q']);
            $rows = $id === null ? [] : self::run($pdo, 'SELECT '.self::SUMMARY_COLUMNS." FROM foods f WHERE f.id = ?{$filterSql}", [$id, ...$filterParams])->fetchAll();
        } else {
            $match = self::toMatchExpression($p['q']);
            if ($match === null) {
                return ['items' => [], 'hasMore' => false];
            }
            $rows = self::run(
                $pdo,
                'SELECT '.self::SUMMARY_COLUMNS.' FROM foods_fts JOIN foods f ON f.id = foods_fts.food_id'
                ." WHERE foods_fts MATCH ?{$filterSql}"
                .' ORDER BY bm25(foods_fts, 0, 10, 4, 2, 0.5), length(f.name), f.id LIMIT ? OFFSET ?',
                [$match, ...$filterParams, $p['pageSize'] + 1, ($p['page'] - 1) * $p['pageSize']],
            )->fetchAll();
            $hasMore = count($rows) > $p['pageSize'];
            $rows = array_slice($rows, 0, $p['pageSize']);
        }
        if ($rows === []) {
            return ['items' => [], 'hasMore' => false];
        }

        $ids = array_column($rows, 'id');
        $per100 = array_fill_keys($ids, []);
        $nutrients = self::run(
            $pdo,
            'SELECT food_id, nutrient_id, per_100 FROM food_nutrients WHERE food_id IN ('.implode(',', array_fill(0, count($ids), '?')).')'
            .' AND nutrient_id IN ('.implode(',', array_fill(0, count(self::SUMMARY_NUTRIENTS), '?')).')',
            [...$ids, ...self::SUMMARY_NUTRIENTS],
        )->fetchAll();
        foreach ($nutrients as $n) {
            $per100[$n['food_id']][$n['nutrient_id']] = $n['per_100'];
        }

        $items = [];
        foreach ($rows as $r) {
            $items[] = self::baseOf($r) + ['per100' => (object) $per100[$r['id']], 'source' => $r['source']];
        }

        return ['items' => $items, 'hasMore' => $hasMore];
    }

    /**
     * One food in full (D2 `SeedFood`, keys in D2 order), or null.
     *
     * @return array<string, mixed>|null
     */
    public static function getFood(PDO $pdo, string $id): ?array
    {
        $r = self::run(
            $pdo,
            'SELECT '.self::SUMMARY_COLUMNS.', f.gtin, f.quantity, f.net_grams, f.servings_per_container, f.ingredients_text,'
            .' f.source_id, f.source_url, f.source_modified FROM foods f WHERE f.id = ?',
            [$id],
        )->fetch();
        if (! is_array($r)) {
            return null;
        }

        $food = self::baseOf($r) + ['source' => $r['source']];
        foreach ([['gtin', 'gtin'], ['quantity', 'quantity']] as [$col, $key]) {
            if ($r[$col] !== null && $r[$col] !== '') {
                $food[$key] = $r[$col];
            }
        }
        if ($r['net_grams'] !== null) {
            $food['netGrams'] = $r['net_grams'];
        }
        if ($r['servings_per_container'] !== null) {
            $food['servingsPerContainer'] = $r['servings_per_container'];
        }
        if ($r['ingredients_text'] !== null && $r['ingredients_text'] !== '') {
            $food['ingredientsText'] = $r['ingredients_text'];
        }
        $food['allergens'] = self::run($pdo, "SELECT allergen_id FROM food_allergens WHERE food_id = ? AND kind = 'contains' ORDER BY allergen_id", [$id])
            ->fetchAll(PDO::FETCH_COLUMN);
        $food['categories'] = self::run($pdo, 'SELECT category_id FROM food_categories WHERE food_id = ? ORDER BY category_id', [$id])
            ->fetchAll(PDO::FETCH_COLUMN);

        $nutrients = [];
        $rows = self::run(
            $pdo,
            'SELECT n.nutrient_id, n.per_100, n.per_serving FROM food_nutrients n JOIN nutrients d ON d.id = n.nutrient_id WHERE n.food_id = ? ORDER BY d.sort',
            [$id],
        )->fetchAll();
        foreach ($rows as $n) {
            $nutrients[$n['nutrient_id']] = $n['per_serving'] !== null
                ? ['per100' => $n['per_100'], 'perServing' => $n['per_serving']]
                : ['per100' => $n['per_100']];
        }
        $food['nutrients'] = (object) $nutrients;
        $food['portions'] = array_map(
            fn (array $p) => ['description' => $p['description'], 'grams' => $p['grams']],
            self::run($pdo, 'SELECT description, grams FROM food_portions WHERE food_id = ? ORDER BY rowid', [$id])->fetchAll(),
        );
        $sourceRef = ['id' => $r['source_id']];
        if ($r['source_url'] !== null && $r['source_url'] !== '') {
            $sourceRef['url'] = $r['source_url'];
        }
        if ($r['source_modified'] !== null && $r['source_modified'] !== '') {
            $sourceRef['modified'] = $r['source_modified'];
        }
        $food['sourceRef'] = $sourceRef;

        return $food;
    }

    /** @return array<string, mixed>|null The food a scanned barcode names (raw or GTIN-14 form). */
    public static function getByBarcode(PDO $pdo, string $code): ?array
    {
        $id = self::resolveBarcode($pdo, $code);

        return $id === null ? null : self::getFood($pdo, $id);
    }
}
