<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Generated\ProfileApiController as Generated;
use App\Models\Profile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * OYL rule (mirrors apps/strapi-oyl's profile controller): ONE profile per owner. A write
 * under a recordId the caller does not have lands on the caller's existing profile (two
 * devices that each created one before syncing converge on the first), and reads list the
 * oldest row first so every device pins the same one. camis mirrors this file from overlay/.
 */
class ProfileApiController extends Generated
{
    private function existingKey(Request $request): ?string
    {
        $m = Profile::query()->forUser($request->user())->orderBy('id')->first();

        return $m?->record_id;
    }

    public function index(Request $request): JsonResponse
    {
        $key = $this->existingKey($request);

        return $key === null ? parent::index($request) : response()->json(['data' => [parent::show($request, $key)->getData(true)['data']]]);
    }

    public function store(Request $request): JsonResponse
    {
        $key = $this->existingKey($request);

        return $key === null ? parent::store($request) : parent::update($request, $key);
    }

    public function update(Request $request, string $key): JsonResponse
    {
        $own = Profile::query()->forUser($request->user())->where('record_id', $key)->exists();
        $existing = $own ? $key : $this->existingKey($request);

        return parent::update($request, $existing ?? $key);
    }
}
