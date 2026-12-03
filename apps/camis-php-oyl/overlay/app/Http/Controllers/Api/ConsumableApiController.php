<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\RefusesForeignRowsAsNotFound;
use App\Http\Controllers\Api\Generated\ConsumableApiController as Generated;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Strapi parity: a PUT or DELETE of someone else's (public) consumable is a 404, never the
 * generated 403. (A new consumable without a visibility is public through the generated model's
 * schema default.) camis mirrors this file from overlay/.
 */
class ConsumableApiController extends Generated
{
    use RefusesForeignRowsAsNotFound;

    public function update(Request $request, string $key): JsonResponse
    {
        $this->notFoundUnlessAllowed($request, $key, 'update');

        return parent::update($request, $key);
    }

    public function destroy(Request $request, string $key): JsonResponse
    {
        $this->notFoundUnlessAllowed($request, $key, 'delete');

        return parent::destroy($request, $key);
    }
}
