<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Support\OylData;
use App\Support\OylFoodDb;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * GET /food-db/{status,search,foods/{id},barcodes/{code}} — adapts App\Support\OylFoodDb (the
 * contract, shared with strapi-oyl via golden bodies) to Laravel. The database path is
 * config('oyl.data_sqlite'); it is opened read-only at most once per request, and only once a
 * request has passed validation. A new file takes effect on the next request.
 */
final class FoodDbController
{
    /** @var array{pdo: \PDO, status: array<string, mixed>}|null|false false = not opened yet this request */
    private array|null|false $handle = false;

    public function status(): JsonResponse
    {
        return $this->send(OylFoodDb::status($this->handle(...)));
    }

    public function search(Request $request): JsonResponse
    {
        return $this->send(OylFoodDb::search($this->handle(...), $request->query()));
    }

    public function findOne(string $id): JsonResponse
    {
        return $this->send(OylFoodDb::findOne($this->handle(...), $id));
    }

    public function barcode(string $code): JsonResponse
    {
        return $this->send(OylFoodDb::barcode($this->handle(...), $code));
    }

    /** @return array{pdo: \PDO, status: array<string, mixed>}|null */
    private function handle(): ?array
    {
        if ($this->handle === false) {
            $path = (string) config('oyl.data_sqlite', '');
            $res = $path !== '' ? OylData::open($path) : ['ok' => false, 'reason' => 'OYL_DATA_SQLITE is not set'];
            $this->handle = $res['ok'] ? $res['handle'] : null;
            if (! $res['ok']) {
                $this->warnOnce($res['reason']);
            }
        }

        return $this->handle;
    }

    /** One warning per distinct reason per hour — every request re-opens, so warning each time would flood the log. */
    private function warnOnce(string $reason): void
    {
        try {
            if (! Cache::add('oyl-data:unavailable:'.md5($reason), true, 3600)) {
                return;
            }
        } catch (Throwable) {
            // no usable cache: warn anyway
        }
        Log::warning("[oyl-data] food database unavailable — food search is off: {$reason}");
    }

    /** @param array{status: int, headers: array<string, string>, body: mixed} $res */
    private function send(array $res): JsonResponse
    {
        return response()->json($res['body'], $res['status'], $res['headers']);
    }
}
