<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Generated\WorkoutRoutineApiController as Generated;
use App\Http\Serializers\WorkoutRoutineSerializer;
use App\Models\WorkoutRoutine;
use App\Support\OylAdmins;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * OYL rules (mirror apps/strapi-oyl's workout-routine controller):
 * - Only admins (OYL_ADMIN_EMAILS) publish to the shared library: anyone else's routine is
 *   stored private whatever the body says, and a missing visibility means private.
 * - A PUT replaces the routine: an omitted description is cleared (the generated update
 *   would keep the old one).
 * - The shared library is admin-managed: any admin may update a PUBLIC row (re-publishing
 *   the starter library from another admin account); its creator stays as it was.
 * camis mirrors this file from overlay/.
 */
class WorkoutRoutineApiController extends Generated
{
    private function isAdmin(Request $request): bool
    {
        return OylAdmins::isAdmin($request->user()?->email, (string) config('oyl.admin_emails', ''));
    }

    private function normalize(Request $request): void
    {
        $data = (array) $request->input('data', []);
        $admin = $this->isAdmin($request);
        $data['visibility'] = $admin && ($data['visibility'] ?? null) === 'public' ? 'public' : 'private';
        $data['category'] = $data['category'] ?? 'other';
        $request->merge(['data' => $data]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->normalize($request);

        return parent::store($request);
    }

    public function update(Request $request, string $key): JsonResponse
    {
        $this->normalize($request);
        $library = $this->libraryRowOfAnother($request, $key);
        if ($library !== null && ! $this->isAdmin($request)) {
            // Strapi parity: a PUT never reaches another creator's row — 404, not the generated
            // 403 (which the client reads as an expired session and logs the person out).
            abort(404);
        }
        if ($library !== null) {
            $columns = WorkoutRoutineSerializer::fromWire((array) $request->input('data', []))['columns'];
            unset($columns['record_id']);
            $library->fill($columns);
            $library->description = $columns['description'] ?? null;
            $library->save();

            return parent::show($request, $key);
        }
        $response = parent::update($request, $key);
        if (($request->input('data.description')) !== null || $response->getStatusCode() >= 300) {
            return $response;
        }
        $m = WorkoutRoutine::query()->forUser($request->user())->where('record_id', $key)->first();
        if ($m === null || $m->description === null) {
            return $response;
        }
        $m->description = null;
        $m->save();

        return parent::show($request, $key);
    }

    public function destroy(Request $request, string $key): JsonResponse
    {
        // Only the creator deletes; someone else's library row is "not found" (Strapi parity).
        if ($this->libraryRowOfAnother($request, $key) !== null) {
            abort(404);
        }

        return parent::destroy($request, $key);
    }

    /** A public row under this key that the caller did not create (null otherwise). */
    private function libraryRowOfAnother(Request $request, string $key): ?WorkoutRoutine
    {
        $row = WorkoutRoutine::query()->where('record_id', $key)->where('visibility', 'public')->first();
        if ($row === null) {
            return null;
        }
        $mine = WorkoutRoutine::query()->forUser($request->user())->where('record_id', $key)
            ->whereExists(fn ($s) => $s->selectRaw('1')->from('workout_routines_creator_lnk')
                ->whereColumn('workout_routines_creator_lnk.workout_routine_id', 'workout_routines.id')
                ->where('workout_routines_creator_lnk.user_id', $request->user()->id))
            ->exists();

        return $mine ? null : $row;
    }
}
