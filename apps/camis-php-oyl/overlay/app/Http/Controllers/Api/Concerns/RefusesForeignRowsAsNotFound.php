<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\Concerns;

use Illuminate\Http\Request;

/**
 * Catalog rows are visible to everyone when public, but only their creator may change or
 * delete them. The generated update/destroy find such a row through scoped() (public or
 * mine) and then fail authorize() with a 403 — which the client reads as an expired
 * session and signs the person out. Strapi answers 404 ("not yours"); so do we.
 * Call before parent::update / parent::destroy.
 */
trait RefusesForeignRowsAsNotFound
{
    protected function notFoundUnlessAllowed(Request $request, string $key, string $ability): void
    {
        $row = $this->scoped($request)->where('record_id', $key)->first();
        if ($row !== null && ! $request->user()->can($ability, $row)) {
            abort(404);
        }
    }
}
