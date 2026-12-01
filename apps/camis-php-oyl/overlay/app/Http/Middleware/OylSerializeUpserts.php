<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/**
 * Serializes `PUT /api/{collection}/{key}` per record. The generated upsert is
 * check-then-insert ("row with this recordId? update : insert") and Strapi's schema puts no
 * unique index on record_id, so two concurrent PUTs for one new record both miss the check
 * and both insert — a duplicate row the client then has to survive. A MySQL named lock
 * (GET_LOCK, connection-scoped) around the request makes the check and the insert atomic
 * per record; different records never contend. Elsewhere (SQLite in dev/e2e, served by a
 * single-process `artisan serve`) it passes straight through.
 *
 * Registered on the `api` group from routes/api-custom.php (bootstrap/app.php is generated).
 */
final class OylSerializeUpserts
{
    /** Seconds a PUT waits for another request on the same record before answering 503. */
    private const WAIT_SECONDS = 10;

    public function handle(Request $request, Closure $next): Response
    {
        $driver = DB::connection()->getDriverName();
        if ($driver !== 'mysql' && $driver !== 'mariadb') {
            return $next($request);
        }

        return self::run(
            $request->method(),
            $request->path(),
            fn () => $next($request),
            fn (string $name): bool => (int) (DB::selectOne('SELECT GET_LOCK(?, ?) AS l', [$name, self::WAIT_SECONDS])->l ?? 0) === 1,
            function (string $name): void { DB::selectOne('SELECT RELEASE_LOCK(?) AS l', [$name]); },
            // A failed write stays in the client's outbox and is retried on its next flush.
            fn () => response()->json(['data' => null, 'error' => [
                'status' => 503, 'name' => 'ServiceUnavailableError', 'message' => 'Record busy, retry', 'details' => (object) [],
            ]], 503),
        );
    }

    /**
     * The lock protocol, free of Laravel so it is testable on its own: run `$next` while
     * holding the record's lock; answer `$busy()` if the lock is not granted.
     *
     * @template T
     * @param Closure(): T $next
     * @param Closure(string): bool $acquire
     * @param Closure(string): void $release
     * @param Closure(): T $busy
     * @return T
     */
    public static function run(string $method, string $path, Closure $next, Closure $acquire, Closure $release, Closure $busy): mixed
    {
        $name = self::lockName($method, $path);
        if ($name === null) {
            return $next();
        }
        if (!$acquire($name)) {
            return $busy();
        }
        try {
            return $next();
        } finally {
            $release($name);
        }
    }

    /** `PUT api/{collection}/{key}` → a per-record lock name (≤ 64 chars, MySQL's limit); else null. */
    public static function lockName(string $method, string $path): ?string
    {
        if (strtoupper($method) !== 'PUT') {
            return null;
        }
        if (preg_match('#^/?api/([a-z][a-z0-9-]*)/([^/]+)$#', $path, $m) !== 1) {
            return null;
        }

        return 'oyl-upsert:' . md5($m[1] . '/' . $m[2]);
    }
}
