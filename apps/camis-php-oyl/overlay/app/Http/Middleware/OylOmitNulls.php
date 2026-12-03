<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * An unset field is absent on the wire, never `null`. Strapi answers null for every unset column,
 * and strapi-oyl strips those before they leave (`stripNulls`, `sanitizeFacts`,
 * `sanitizeMoneyRow`): the domain codecs read an optional as a missing key, and some reject null
 * (`nutritionFactsFromJSON`: "nutrient transFat must be a number"), failing the whole boot. camis
 * answers Strapi's nulls too, rows and components alike, so this drops them from `data`.
 *
 * Registered on the `api` group from routes/api-custom.php (bootstrap/app.php is generated).
 */
final class OylOmitNulls
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        if ($response instanceof JsonResponse && self::appliesTo($request->path())) {
            $response->setData(self::body($response->getData()));
        }

        return $response;
    }

    /** /food-db answers bodies held byte-for-byte to strapi-oyl's goldens; it is left alone. */
    public static function appliesTo(string $path): bool
    {
        return preg_match('#^/?api/food-db(/|$)#', $path) !== 1;
    }

    /**
     * The body with every null-valued key under `data` dropped, at any depth. Takes the body as
     * `JsonResponse::getData()` gives it (objects as stdClass), so `{}` stays an object on the wire.
     * A `data: null` (an error envelope's) is left as it is.
     */
    public static function body(mixed $body): mixed
    {
        if ($body instanceof \stdClass && isset($body->data)) {
            $body->data = self::omit($body->data);
        }

        return $body;
    }

    private static function omit(mixed $value): mixed
    {
        if (is_array($value)) {
            return array_map(self::omit(...), $value);
        }
        if ($value instanceof \stdClass) {
            $out = new \stdClass();
            foreach (get_object_vars($value) as $key => $item) {
                if ($item !== null) {
                    $out->{$key} = self::omit($item);
                }
            }

            return $out;
        }

        return $value;
    }
}
