<?php

namespace App\Http\Controllers\Farm;

use App\Support\Farm\FarmAccess;
use App\Support\Farm\FarmGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

/** Принимает команды оператора и передаёт запуск в существующую очередь Farm. */
final class ProductionController
{
    public function __construct(private readonly FarmGateway $farm) {}

    private function geoSampleKey(Request $request, string $hash): string
    {
        return 'farm:geo-sample:'.$request->user()->getAuthIdentifier().':'.$hash;
    }

    public function production(Request $request): JsonResponse
    {
        abort_unless(FarmAccess::allowed($request), 403);
        if ($request->has('preview')) {
            $query = $request->validate([
                'preview' => ['required', 'in:geo'],
                'type' => ['required', 'in:VALIDATE_GEO'],
                'previous_scope' => ['sometimes', 'string', 'regex:/^[a-f0-9]{64}$/D'],
            ]);
            $previous = isset($query['previous_scope'])
                ? Cache::get($this->geoSampleKey($request, $query['previous_scope']), [])
                : [];
            $sample = $this->farm->run($request, [
                'action' => 'geo_preview',
                'previous' => $previous,
            ]);
            if ($sample['targets']) {
                Cache::put(
                    $this->geoSampleKey($request, $sample['scope_sha256']),
                    array_column($sample['targets'], 'author_uid'),
                    now()->addHour(),
                );
            }

            return response()->json($sample)->header('Cache-Control', 'private, no-store');
        }

        $filters = $request->validate([
            'type' => ['nullable', 'string', 'max:32'],
            'status' => ['nullable', 'string', 'max:16'],
        ]);

        return response()->json(
            $this->farm->run($request, ['action' => 'production', ...$filters]) + [
                'can_develop' => FarmAccess::canDevelop($request),
            ],
        );
    }

    public function submit(Request $request): JsonResponse
    {
        abort_unless(FarmAccess::allowed($request), 403);
        if ($request->input('type') === 'AUTHOR_PUBLICATIONS_PROBE_V1') {
            $input = $request->validate([
                'device_id' => ['required', 'uuid'],
                'mode' => ['required', 'in:start,pause,cancel'],
                'expected_run_id' => ['present', 'nullable', 'uuid'],
                'request_id' => ['required_if:mode,cancel', 'nullable', 'uuid'],
            ]);

            return response()->json(
                $this->farm->run($request, [
                    'action' => 'background_publication_control',
                    ...$input,
                ]),
            );
        }
        $run = match ($request->input('type')) {
            'PUBLICATION_LINK_V1' => 'publication',
            'AUTHOR_PUBLICATIONS_V1' => 'week_publication',
            'VALIDATE_GEO' => 'geo',
            default => null,
        };
        if ($run !== null && $request->input('mode') === 'continuous') {
            $intent = $request->validate([
                'device_id' => ['required', 'uuid'],
                'request_id' => ['required', 'uuid:4'],
            ]);

            return response()->json(
                $this->farm->run($request, ['action' => $run.'_run_start', ...$intent]),
                201,
            );
        }
        if ($run !== null && in_array($request->input('mode'), ['pause', 'resume'], true)) {
            $control = $request->validate([
                'device_id' => ['required', 'uuid'],
                'run_id' => ['required', 'uuid'],
                'mode' => ['required', 'in:pause,resume'],
                'revision' => ['required', 'integer:strict', 'min:0', 'max:4294967294'],
            ]);

            return response()->json(
                $this->farm->run($request, ['action' => $run.'_run_control', ...$control]),
            );
        }
        if ($request->input('type') === 'PUBLICATION_LINK_V1') {
            $intent = $request->validate([
                'device_id' => ['required', 'uuid'],
                'request_id' => ['required', 'uuid:4'],
                'username' => ['required', 'string', 'regex:/\A[A-Za-z0-9._]{0,23}[A-Za-z0-9_]\z/'],
            ]);

            return response()->json(
                $this->farm->run($request, ['action' => 'publication_link_start', ...$intent]),
                201,
            );
        }
        if ($request->input('type') === 'VALIDATE_GEO' && $request->has('scope_sha256')) {
            $geo = $request->validate([
                'device_id' => ['required', 'uuid'],
                'request_id' => ['required', 'uuid:4'],
                'scope_sha256' => ['required', 'string', 'regex:/^[a-f0-9]{64}$/D'],
            ]);

            $selected = Cache::get($this->geoSampleKey($request, $geo['scope_sha256']), []);

            return response()->json(
                $this->farm->run($request, [
                    'action' => 'fresh_geo_submit',
                    ...$geo,
                    'selected' => $selected,
                ]),
                201,
            );
        }
        $input = $request->validate([
            'origin_device_id' => ['sometimes', 'uuid'],
            'type' => [
                'required',
                'string',
                'in:IMPORT_FEED,VALIDATE_GEO,DISCOVER_VIDEOS,REFRESH_METRICS,COLLECT_COMMENTS',
            ],
            'source' => [
                'missing_unless:type,IMPORT_FEED',
                'required_with:request_id',
                'string',
                'in:apify',
            ],
            'request_id' => ['missing_unless:type,IMPORT_FEED', 'required_with:source', 'uuid:4'],
            'requested_count' => [
                'missing_unless:source,apify',
                'required_with:max_charge_cents',
                'integer:strict',
                'between:100,10000',
            ],
            'max_charge_cents' => [
                'missing_unless:source,apify',
                'required_with:requested_count',
                'integer:strict',
                'min:1',
            ],
        ]);

        return response()->json(
            $this->farm->run($request, ['action' => 'production_submit', ...$input]),
            201,
        );
    }

    public function evaluate(Request $request): JsonResponse
    {
        return response()->json(
            $this->farm->run($request, [
                'action' => 'production_submit',
                'type' => 'EVALUATE_VIDEO',
                ...$request->validate(['origin_device_id' => ['sometimes', 'uuid']]),
            ]),
            201,
        );
    }

    public function queue(Request $request): JsonResponse
    {
        abort_unless(FarmAccess::allowed($request), 403);
        $request->validate(['paused' => ['required', 'boolean']]);

        return response()->json(
            $this->farm->run($request, [
                'action' => 'production_control',
                'paused' => $request->boolean('paused'),
            ]),
        );
    }

    public function cancel(Request $request, string $id): JsonResponse
    {
        return response()->json(
            $this->farm->run($request, ['action' => 'production_cancel', 'id' => $id]),
        );
    }
}
