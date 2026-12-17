<?php

declare(strict_types=1);

// Hand-written OYL routes. camis mirrors this file from overlay/ on every build; it is
// required inside the generated StrapiErrors group, so errors here carry the Strapi envelope.

use App\Http\Controllers\Api\FoodDbController;
use App\Http\Middleware\OylOmitNulls;
use App\Http\Middleware\StrapiJwtGuard;
use App\Http\Serializers\AccountSerializer;
use App\Http\Serializers\ActivitySerializer;
use App\Http\Serializers\WorkoutRoutineSerializer;
use App\Http\Serializers\MealTemplateSerializer;
use App\Http\Serializers\ActivitySessionSerializer;
use App\Http\Serializers\BudgetSerializer;
use App\Http\Serializers\ConsumableProductSerializer;
use App\Http\Serializers\ConsumableSerializer;
use App\Http\Serializers\ConsumptionSerializer;
use App\Http\Serializers\GoalSerializer;
use App\Http\Serializers\MeasurementSerializer;
use App\Http\Serializers\NoteSerializer;
use App\Http\Serializers\PlanSerializer;
use App\Http\Serializers\VaultDocumentSerializer;
use App\Http\Serializers\PossessionSerializer;
use App\Http\Serializers\SubscriptionSerializer;
use App\Http\Serializers\ContactSerializer;
use App\Http\Serializers\GiftIdeaSerializer;
use App\Http\Serializers\ProfileSerializer;
use App\Http\Serializers\TransactionSerializer;
use App\Models\Account;
use App\Models\Activity;
use App\Models\WorkoutRoutine;
use App\Models\MealTemplate;
use App\Models\ActivitySession;
use App\Models\Budget;
use App\Models\Consumable;
use App\Models\ConsumableProduct;
use App\Models\Consumption;
use App\Models\Goal;
use App\Models\Measurement;
use App\Models\Note;
use App\Models\Plan;
use App\Models\VaultDocument;
use App\Models\Possession;
use App\Models\Subscription;
use App\Models\Contact;
use App\Models\GiftIdea;
use App\Models\Profile;
use App\Models\Transaction;
use App\Support\OylAdmins;
use App\Support\OylMoney;
use App\Support\StrapiComponents;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

// strapi-oyl answers an unset field as an absent key; camis answers Strapi's null. Route
// middleware groups resolve at dispatch, so pushing from here (inside route loading) applies
// to every api route, generated ones included — bootstrap/app.php is generated, not overlay.
Route::getFacadeRoot()->pushMiddlewareToGroup('api', OylOmitNulls::class);

/**
 * One boot read: every backed collection in scope for the signed-in user, keyed by the
 * REST plural path the client routes by (packages/all-of-oyl/src/client/storage/bootstrap.ts
 * PATH_BY_COLLECTION). Rows go through the same `forUser` scope, the same per-row
 * `can('view')` check, and the same serializer as each collection's own index(), so they
 * decode identically whichever path fetched them. Unlike index(), this closure does not
 * run the class-level `viewAny` check — every grant that reads a type also permits viewAny
 * today, so this is a no-op in practice; if a role-gated type is ever added, add
 * `Gate::authorize('viewAny', $model)` per collection above. Guarded by the same
 * `StrapiJwtGuard` as the generated routes.
 */
Route::middleware(StrapiJwtGuard::class)->get('/bootstrap', function (Request $request) {
    $user = $request->user();
    $collections = [
        'notes' => Note::class,
        'consumptions' => Consumption::class,
        'transactions' => Transaction::class,
        'measurements' => Measurement::class,
        'activity-sessions' => ActivitySession::class,
        'accounts' => Account::class,
        'budgets' => Budget::class,
        'goals' => Goal::class,
        'plans' => Plan::class,
        'vault-documents' => VaultDocument::class,
        'possessions' => Possession::class,
        'subscriptions' => Subscription::class,
        'contacts' => Contact::class,
        'gift-ideas' => GiftIdea::class,
        'profiles' => Profile::class,
        'activities' => Activity::class,
        'workout-routines' => WorkoutRoutine::class,
        'consumables' => Consumable::class,
        'consumable-products' => ConsumableProduct::class,
        'meal-templates' => MealTemplate::class,
    ];
    $serializers = [
        Note::class => NoteSerializer::class,
        Consumption::class => ConsumptionSerializer::class,
        Transaction::class => TransactionSerializer::class,
        Measurement::class => MeasurementSerializer::class,
        ActivitySession::class => ActivitySessionSerializer::class,
        Account::class => AccountSerializer::class,
        Budget::class => BudgetSerializer::class,
        Goal::class => GoalSerializer::class,
        Plan::class => PlanSerializer::class,
        VaultDocument::class => VaultDocumentSerializer::class,
        Possession::class => PossessionSerializer::class,
        Subscription::class => SubscriptionSerializer::class,
        Contact::class => ContactSerializer::class,
        GiftIdea::class => GiftIdeaSerializer::class,
        Profile::class => ProfileSerializer::class,
        Activity::class => ActivitySerializer::class,
        WorkoutRoutine::class => WorkoutRoutineSerializer::class,
        Consumable::class => ConsumableSerializer::class,
        ConsumableProduct::class => ConsumableProductSerializer::class,
        MealTemplate::class => MealTemplateSerializer::class,
    ];

    // The relation each row's `ownerId`/`creatorId` resolves through — one entry per
    // $collections model, mirroring the `->with([...])` of the generated controller's
    // scoped(). In the Strapi storage layout that id comes off a belongsToMany accessor, so
    // without this eager load the per-row `can('view')` below costs one query per row.
    $owners = [
        Note::class => 'owner',
        Consumption::class => 'owner',
        Transaction::class => 'owner',
        Measurement::class => 'owner',
        ActivitySession::class => 'owner',
        Account::class => 'owner',
        Budget::class => 'owner',
        Goal::class => 'owner',
        Plan::class => 'owner',
        VaultDocument::class => 'owner',
        Possession::class => 'owner',
        Subscription::class => 'owner',
        Contact::class => 'owner',
        GiftIdea::class => 'owner',
        Profile::class => 'owner',
        Activity::class => 'creator',
        WorkoutRoutine::class => 'creator',
        Consumable::class => 'creator',
        ConsumableProduct::class => 'creator',
        MealTemplate::class => 'creator',
    ];

    // The OYL money coercion the collection's own controller applies (App\Support\OylMoney):
    // `minor` leaves as a JSON number, matching strapi-oyl rather than stock Strapi.
    $moneyFields = [
        Transaction::class => 'amount',
        Budget::class => 'limit',
    ];

    $data = [];
    foreach ($collections as $path => $model) {
        $serializer = $serializers[$model];
        $money = $moneyFields[$model] ?? null;
        $query = $model::query()->forUser($user)->with([$owners[$model]]);
        // One profile per owner: only the oldest row, as ProfileApiController::index lists.
        $rows = $model === Profile::class ? $query->orderBy('id')->limit(1)->get() : $query->get();
        // Components live in Strapi's _cmps/component tables; the model trait loads them lazily
        // per row, so preload the whole page here (one query per component table per collection).
        StrapiComponents::load($rows, $model::COMPONENT_MAP);
        $data[$path] = $rows
            ->filter(fn (Model $m) => $user->can('view', $m))
            ->map(fn (Model $m) => $money === null
                ? $serializer::toWire($m)
                : OylMoney::inWire($serializer::toWire($m), $money))
            ->values()
            ->all();
    }

    return response()->json(['data' => $data, 'meta' => []]);
});

/**
 * The signed-in user's access level (mirrors apps/strapi-oyl/src/api/access): `{ admin }` from
 * the OYL_ADMIN_EMAILS allowlist. The app shows the Status screen to admins only.
 */
Route::middleware(StrapiJwtGuard::class)->get('/access', fn (Request $request) => response()->json([
    'admin' => OylAdmins::isAdmin($request->user()?->email, (string) config('oyl.admin_emails', '')),
]));

/** Pre-auth probe from the client; Google OAuth is not part of this backend. */
Route::get('/google/config', fn () => response()->json(['configured' => false]));

/**
 * The oyl-data food database (mirrors apps/strapi-oyl/src/api/food-db): `status` is public (the
 * client probes it before sign-in, like /google/config); the data routes need a JWT. Reads only;
 * OylOmitNulls leaves their bodies as they are (held to strapi-oyl's goldens).
 */
Route::get('/food-db/status', [FoodDbController::class, 'status']);
Route::middleware(StrapiJwtGuard::class)->group(function (): void {
    Route::get('/food-db/search', [FoodDbController::class, 'search']);
    Route::get('/food-db/foods/{id}', [FoodDbController::class, 'findOne']);
    Route::get('/food-db/barcodes/{code}', [FoodDbController::class, 'barcode']);
});
