<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Validator;
use Inertia\Inertia;
use Inertia\Response;

final class FarmDashboardController extends Controller
{
    public static function allowed(Request $request): bool
    {
        $ids = array_filter(array_map('trim', explode(',', (string) config('farm.operator_ids'))));

        return $request->user() && in_array((string) $request->user()->getAuthIdentifier(), $ids, true);
    }

    public static function canDevelop(Request $request): bool
    {
        $ids = array_map('trim', explode(',', (string) config('farm.developer_ids')));

        return self::allowed($request) && in_array((string) $request->user()->getAuthIdentifier(), $ids, true);
    }

    private function farm(Request $request, array $input): array
    {
        abort_unless(self::allowed($request), 403);
        $process = Process::timeout(14)->input(json_encode($input, JSON_THROW_ON_ERROR))
            ->run(['/usr/bin/sudo', '-n', '-u', 'popfarm', '--', '/usr/bin/php', '/PopTracker Farm/server/bin/dashboard.php']);
        $data = json_decode($process->output(), true);
        if ($process->exitCode() === 2 && isset($data['status'])) {
            if (($data['error'] ?? '') === 'exit_changed') {
                abort(409, 'Назначение прокси уже изменилось. Загрузите текущие настройки.');
            }
            abort(in_array($data['status'], [404, 409, 422], true) ? $data['status'] : 422, $data['status'] === 409 ? ($data['error'] ?? 'Команда недоступна.') : 'Проверьте устройство и параметры задания.');
        }
        abort_unless($process->successful() && is_array($data), 503, 'Farm временно недоступна.');

        return $data;
    }

    public function index(Request $request): Response
    {
        abort_unless(self::allowed($request), 403);

        return Inertia::render('farm-dashboard', ['canDevelop' => self::canDevelop($request)]);
    }

    public function snapshot(Request $request): JsonResponse
    {
        abort_unless(self::canDevelop($request), 403);

        return response()->json($this->farm($request, ['action' => 'snapshot']));
    }

    public function store(Request $request): JsonResponse
    {
        abort_unless(self::canDevelop($request), 403);
        $v = $request->validate(['target' => ['required', 'string', 'max:36'], 'type' => ['required', 'string', 'max:32'],
            'payload' => ['present', 'array', 'max:2']]);

        return response()->json($this->farm($request, ['action' => 'create', 'target' => $v['target'],
            'type' => $v['type'], 'payload' => (object) $v['payload']]), 201);
    }

    public function deviceProxy(Request $request, string $device): JsonResponse
    {
        return response()->json($this->farm($request, ['action' => 'exit_show', 'device_id' => strtolower($device)]));
    }

    public function updateDeviceProxy(Request $request, string $device): JsonResponse
    {
        abort_unless(self::allowed($request), 403);
        abort_unless($request->isJson(), 415);
        // The global form middleware trims strings and converts "" to null. For SOCKS
        // credentials spaces are significant, and null explicitly retains a password.
        $input = json_decode($request->getContent(), true);
        $clear = $request->isMethod('delete');
        $rules = ['expected_proxy_id' => $clear ? ['required', 'uuid'] : ['present', 'nullable', 'uuid']];
        if (!$clear) {
            $rules += [
                'host' => ['required', 'string', 'max:253'], 'port' => ['required', 'integer:strict', 'between:1,65535'],
                'username' => ['present', 'string', 'max:255'], 'password' => ['present', 'nullable', 'string', 'max:255'],
            ];
        }
        $validator = Validator::make(is_array($input) ? $input : [], $rules);
        if ($validator->fails()) {
            return response()->json(['message' => 'Проверьте параметры прокси.'], 422);
        }

        return response()->json($this->farm($request, [
            'action' => $clear ? 'exit_clear' : 'exit_set', 'device_id' => strtolower($device), ...$validator->validated(),
        ]));
    }

    private function geoSampleKey(Request $request, string $hash): string
    {
        return 'farm:geo-sample:'.$request->user()->getAuthIdentifier().':'.$hash;
    }

    public function production(Request $request): JsonResponse
    {
        abort_unless(self::allowed($request), 403);
        if ($request->has('preview')) {
            $query = $request->validate([
                'preview' => ['required', 'in:geo'], 'type' => ['required', 'in:VALIDATE_GEO'],
                'previous_scope' => ['sometimes', 'string', 'regex:/^[a-f0-9]{64}$/D'],
            ]);
            $previous = isset($query['previous_scope'])
                ? Cache::get($this->geoSampleKey($request, $query['previous_scope']), []) : [];
            $sample = $this->farm($request, ['action' => 'geo_preview', 'previous' => $previous]);
            if ($sample['targets']) {
                Cache::put($this->geoSampleKey($request, $sample['scope_sha256']),
                    array_column($sample['targets'], 'author_uid'), now()->addHour());
            }

            return response()->json($sample)->header('Cache-Control', 'private, no-store');
        }

        $filters = $request->validate(['type' => ['nullable', 'string', 'max:32'], 'status' => ['nullable', 'string', 'max:16']]);

        return response()->json($this->farm($request, ['action' => 'production', ...$filters]) + ['can_develop' => self::canDevelop($request)]);
    }

    public function submit(Request $request): JsonResponse
    {
        abort_unless(self::allowed($request), 403);
        if ($request->input('type') === 'VALIDATE_GEO' && $request->has('scope_sha256')) {
            $geo = $request->validate([
                'device_id' => ['required', 'uuid'], 'request_id' => ['required', 'uuid:4'],
                'scope_sha256' => ['required', 'string', 'regex:/^[a-f0-9]{64}$/D'],
            ]);

            $selected = Cache::get($this->geoSampleKey($request, $geo['scope_sha256']), []);

            return response()->json($this->farm($request, ['action' => 'fresh_geo_submit', ...$geo, 'selected' => $selected]), 201);
        }
        $input = $request->validate([
            'type' => ['required', 'string', 'in:IMPORT_FEED,VALIDATE_GEO,DISCOVER_VIDEOS,REFRESH_METRICS,COLLECT_COMMENTS'],
            'source' => ['missing_unless:type,IMPORT_FEED', 'required_with:request_id', 'string', 'in:apify'],
            'request_id' => ['missing_unless:type,IMPORT_FEED', 'required_with:source', 'uuid:4'],
            'requested_count' => ['missing_unless:source,apify', 'required_with:max_charge_cents', 'integer:strict', 'between:100,10000'],
            'max_charge_cents' => ['missing_unless:source,apify', 'required_with:requested_count', 'integer:strict', 'min:1'],
        ]);

        return response()->json($this->farm($request, ['action' => 'production_submit', ...$input]), 201);
    }

    public function evaluate(Request $request): JsonResponse
    {
        return response()->json($this->farm($request, ['action' => 'production_submit', 'type' => 'EVALUATE_VIDEO']), 201);
    }

    public function queue(Request $request): JsonResponse
    {
        abort_unless(self::allowed($request), 403);
        $request->validate(['paused' => ['required', 'boolean']]);

        return response()->json($this->farm($request, ['action' => 'production_control', 'paused' => $request->boolean('paused')]));
    }

    public function cancel(Request $request, string $id): JsonResponse
    {
        return response()->json($this->farm($request, ['action' => 'production_cancel', 'id' => $id]));
    }
}
