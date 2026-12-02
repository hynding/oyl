<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\RefusesForeignRowsAsNotFound;
use App\Http\Controllers\Api\Generated\ConsumableApiController as Generated;
use App\Models\Consumable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Strapi parity (mirrors apps/strapi-oyl's consumable controller):
 * - A PUT or DELETE of someone else's (public) consumable is a 404, never the generated 403.
 * - A NEW consumable whose body carries no visibility is public (Strapi's schema default; the
 *   column itself defaults to NULL, which the catalog filter treats as private). The client's
 *   Consumable codec never sends one, so without this every food added through this API —
 *   hand-made or copied from the food database — was visible to its creator only. An update
 *   without a visibility leaves the stored one as it is, as on Strapi.
 * camis mirrors this file from overlay/.
 */
class ConsumableApiController extends Generated
{
    use RefusesForeignRowsAsNotFound;

    public function store(Request $request): JsonResponse
    {
        $this->defaultToPublic($request);

        return parent::store($request);
    }

    public function update(Request $request, string $key): JsonResponse
    {
        $this->notFoundUnlessAllowed($request, $key, 'update');
        if (! Consumable::query()->where('record_id', $key)->exists()) {
            $this->defaultToPublic($request); // the PUT upsert is creating it
        }

        return parent::update($request, $key);
    }

    public function destroy(Request $request, string $key): JsonResponse
    {
        $this->notFoundUnlessAllowed($request, $key, 'delete');

        return parent::destroy($request, $key);
    }

    private function defaultToPublic(Request $request): void
    {
        $data = (array) $request->input('data', []);
        if (! is_string($data['visibility'] ?? null) || $data['visibility'] === '') {
            $data['visibility'] = 'public';
            $request->merge(['data' => $data]);
        }
    }
}
