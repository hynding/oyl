<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Generated\ProfileApiController as Generated;
use App\Models\Profile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * OYL rules (mirror apps/strapi-oyl's profile controller):
 * - ONE profile per owner. A write under a recordId the caller does not have lands on the
 *   caller's existing profile (two devices that each created one before syncing converge
 *   on the first), and reads list only that (oldest) row, so every device pins the same one.
 * - A PUT replaces the profile: a field the body leaves out is cleared (the client omits a
 *   cleared birthday/weight/…; the generated update would keep the old value).
 * camis mirrors this file from overlay/.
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

        return $key === null ? parent::store($request) : $this->update($request, $key);
    }

    public function update(Request $request, string $key): JsonResponse
    {
        $own = Profile::query()->forUser($request->user())->where('record_id', $key)->exists();
        $target = ($own ? $key : $this->existingKey($request)) ?? $key;
        // The row keeps its own recordId: the generated update would copy the body's onto it.
        $request->merge(['data' => array_merge((array) $request->input('data', []), ['recordId' => $target])]);
        $response = parent::update($request, $target);

        return $this->clearAbsent($request, $target) ? parent::show($request, $target) : $response;
    }

    /** Optional columns, by wire key, that a replacing PUT clears when the body omits them. */
    private const OPTIONAL = [
        'units' => 'units', 'birthday' => 'birthday', 'weightKg' => 'weight_kg', 'heightCm' => 'height_cm',
        'gender' => 'gender', 'location' => 'location',
    ];

    private function clearAbsent(Request $request, string $key): bool
    {
        $data = (array) $request->input('data', []);
        $m = Profile::query()->forUser($request->user())->where('record_id', $key)->first();
        if ($m === null) {
            return false;
        }
        $changed = false;
        foreach (self::OPTIONAL as $wire => $column) {
            if (($data[$wire] ?? null) === null && $m->{$column} !== null) {
                $m->{$column} = null;
                $changed = true;
            }
        }
        if ($changed) {
            $m->save();
        }

        return $changed;
    }
}
