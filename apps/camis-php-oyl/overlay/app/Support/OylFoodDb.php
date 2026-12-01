<?php

declare(strict_types=1);

namespace App\Support;

use stdClass;

/**
 * The /food-db/* HTTP contract — status codes, headers and bodies — as plain PHP, mirroring
 * apps/strapi-oyl/src/api/food-db/controllers/food-db.ts. FoodDbController only adapts these to
 * Laravel responses; test/food-db.test.ts holds them to strapi-oyl's golden bodies.
 *
 * Errors are built here in Strapi's own envelope (`{ data: null, error: { status, name, message,
 * details: {} } }`) rather than via abort(): the generated StrapiErrors renderer names a 400 or
 * 503 `HttpError` and drops `data`/`details`.
 *
 * `$handle` opens the database lazily, so a bad request (400/404) never touches the file — params
 * are validated before availability, as on strapi-oyl.
 *
 * @phpstan-type Http array{status: int, headers: array<string, string>, body: mixed}
 */
final class OylFoodDb
{
    /** Search answers change little within a release; foods never do. Per-user (behind auth), so private. */
    public const SEARCH_CACHE = 'private, max-age=300';

    public const FOOD_CACHE = 'private, max-age=86400';

    /** A food id as oyl-data mints them; anything else cannot exist, so it is a plain 404. */
    private const FOOD_ID = '/^(off|fdc|manual):[A-Za-z0-9_-]{1,64}$/';

    /**
     * Always 200: `{ available: true, release, builtAt, schemaVersion, counts }` or `{ available: false }`.
     *
     * @param  callable(): (array{pdo: \PDO, status: array<string, mixed>}|null)  $handle
     * @return Http
     */
    public static function status(callable $handle): array
    {
        $h = $handle();

        return self::ok(['data' => $h === null ? ['available' => false] : $h['status']]);
    }

    /**
     * @param  callable(): (array{pdo: \PDO, status: array<string, mixed>}|null)  $handle
     * @param  array<string, mixed>  $query
     * @return Http
     */
    public static function search(callable $handle, array $query): array
    {
        $p = OylData::parseSearchParams($query);
        if (! $p['ok']) {
            return self::error(400, 'BadRequestError', $p['error']);
        }
        $h = $handle();
        if ($h === null) {
            return self::unavailable();
        }
        $res = OylData::search($h['pdo'], $p['value']);

        return self::ok(
            [
                'data' => $res['items'],
                'meta' => ['page' => $p['value']['page'], 'pageSize' => $p['value']['pageSize'], 'hasMore' => $res['hasMore'], 'release' => $h['status']['release']],
            ],
            ['Cache-Control' => self::SEARCH_CACHE],
        );
    }

    /**
     * @param  callable(): (array{pdo: \PDO, status: array<string, mixed>}|null)  $handle
     * @return Http
     */
    public static function findOne(callable $handle, string $id): array
    {
        if (preg_match(self::FOOD_ID, $id) !== 1) {
            return self::notFound();
        }
        $h = $handle();
        if ($h === null) {
            return self::unavailable();
        }
        $food = OylData::getFood($h['pdo'], $id);

        return $food === null ? self::notFound() : self::ok(['data' => $food], ['Cache-Control' => self::FOOD_CACHE]);
    }

    /**
     * @param  callable(): (array{pdo: \PDO, status: array<string, mixed>}|null)  $handle
     * @return Http
     */
    public static function barcode(callable $handle, string $code): array
    {
        if (preg_match(OylData::BARCODE, $code) !== 1) {
            return self::error(400, 'BadRequestError', 'code must be 8–14 digits');
        }
        $h = $handle();
        if ($h === null) {
            return self::unavailable();
        }
        $food = OylData::getByBarcode($h['pdo'], $code);

        return $food === null ? self::notFound() : self::ok(['data' => $food], ['Cache-Control' => self::FOOD_CACHE]);
    }

    /**
     * @param  array<string, string>  $headers
     * @return Http
     */
    private static function ok(mixed $body, array $headers = []): array
    {
        return ['status' => 200, 'headers' => $headers, 'body' => $body];
    }

    /** @return Http */
    private static function notFound(): array
    {
        return self::error(404, 'NotFoundError', 'Food not found');
    }

    /** @return Http The reason stays in the server log — it would leak a filesystem path. */
    private static function unavailable(): array
    {
        return self::error(503, 'ServiceUnavailableError', 'Food database unavailable');
    }

    /** @return Http */
    private static function error(int $status, string $name, string $message): array
    {
        return [
            'status' => $status,
            'headers' => [],
            'body' => ['data' => null, 'error' => ['status' => $status, 'name' => $name, 'message' => $message, 'details' => new stdClass]],
        ];
    }
}
