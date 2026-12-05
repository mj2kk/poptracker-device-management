<?php

namespace App\Http\Controllers\Farm;

use App\Support\Farm\FarmAccess;
use App\Support\Farm\FarmGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/** Оператор видит устройства, технические задания доступны разработчику с правами оператора. */
final class FarmDashboardController
{
    public function __construct(private readonly FarmGateway $farm) {}

    public function index(Request $request): Response
    {
        abort_unless(FarmAccess::allowed($request), 403);

        return Inertia::render('farm-dashboard', [
            'canDevelop' => FarmAccess::canDevelop($request),
        ]);
    }

    public function snapshot(Request $request): JsonResponse
    {
        abort_unless(FarmAccess::canDevelop($request), 403);

        return response()->json($this->farm->run($request, ['action' => 'snapshot']));
    }

    public function store(Request $request): JsonResponse
    {
        abort_unless(FarmAccess::canDevelop($request), 403);
        $validated = $request->validate([
            'target' => ['required', 'string', 'max:36'],
            'type' => ['required', 'string', 'max:32'],
            'payload' => ['present', 'array', 'max:2'],
        ]);

        return response()->json(
            $this->farm->run($request, [
                'action' => 'create',
                'target' => $validated['target'],
                'type' => $validated['type'],
                'payload' => (object) $validated['payload'],
            ]),
            201,
        );
    }
}
