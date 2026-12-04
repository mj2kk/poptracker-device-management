<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Validator;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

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
        $process = Process::timeout($input['action'] === 'exit_check' ? 23 : 14)->input(json_encode($input, JSON_THROW_ON_ERROR))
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

    public function revealEnrollment(Request $request, string $device): JsonResponse
    {
        abort_unless(self::canDevelop($request), 403);
        $receipt=$this->farm($request,['action'=>'enrollment_reveal','device_id'=>strtolower($device)]);
        return response()->json(['code'=>$receipt['code'],'expires_at'=>$receipt['expires_at']])
            ->header('Cache-Control','private, no-store');
    }

    private function collectionStudioDetails(array $snapshot): array
    {
        if (empty($snapshot['rows'])) { return $snapshot; }
        $paths = array_values(array_filter(array_column(array_column($snapshot['rows'], 'details'), 'evidence')));
        if (!$paths) { return $snapshot; }
        sort($paths);
        try {
            $records = Cache::remember('farm:studio-journal:v2:'.hash('sha256', implode('|', $paths)), 60, static fn () =>
                \Illuminate\Support\Facades\DB::table('poptracker_studio_search_snapshots')->whereIn('evidence_path', $paths)
                    ->get(['evidence_path', 'query', 'snapshot_key', 'window_start', 'window_end'])
                    ->mapWithKeys(static fn (object $record) => [$record->evidence_path => [
                        'query' => $record->query,
                        'period' => $record->window_start.' — '.$record->window_end,
                        'snapshot_key' => $record->snapshot_key,
                    ]])->all());
        } catch (\Illuminate\Database\QueryException $e) {
            report($e);
            return $snapshot;
        }
        foreach ($snapshot['rows'] as &$row) {
            $record = $records[$row['details']['evidence'] ?? ''] ?? null;
            if ($record) {
                $row['details'] = [...$row['details'], ...$record];
            }
        }
        unset($row);
        return $snapshot;
    }

    public function collectionPage(Request $request): JsonResponse
    {
        abort_unless(self::allowed($request), 403);
        $query = $request->validate([
            'days' => ['sometimes','integer','in:1,7'],
            'device_id' => ['sometimes',$request->query('device_id') === 'unassigned' ? 'in:unassigned' : 'uuid'],
            'page' => ['sometimes','integer','between:1,10000000'],
            'per_page' => ['sometimes','integer','in:10,20,50,100'],
            'anchor' => ['required_with:as_of','integer','min:0'],
            'as_of' => ['required_with:anchor','integer','min:1'],
        ]);
        $input = ['action'=>'collection_page','days'=>(int)($query['days']??1),
            'page'=>(int)($query['page']??1),'per_page'=>(int)($query['per_page']??20)];
        if (isset($query['device_id'])) { $input['device_id'] = strtolower($query['device_id']); }
        if (isset($query['anchor'])) { $input += ['anchor'=>(int)$query['anchor'],'as_of'=>(int)$query['as_of']]; }
        return response()->json($this->collectionStudioDetails($this->farm($request,$input)))
            ->header('Cache-Control','private, no-store');
    }

    public function collectionStream(Request $request): StreamedResponse
    {
        abort_unless(self::allowed($request), 403);
        $query = $request->validate([
            'days' => ['sometimes', 'integer', 'in:1,7'],
            'device_id' => ['sometimes', $request->query('device_id') === 'unassigned' ? 'in:unassigned' : 'uuid'],
            'period' => ['sometimes','in:5m,15m,1h,today,7d,30d,month,custom'],
            'zone' => ['required_with:period','timezone'],
            'step' => ['sometimes','integer','in:0,300,900,3600,14400,86400'],
            'from' => ['required_if:period,custom','date_format:Y-m-d','after_or_equal:1970-01-01'],
            'to' => ['required_if:period,custom','date_format:Y-m-d','after_or_equal:from'],
            'before' => ['sometimes', 'integer', 'min:1'],
        ]);
        $input = ['action' => 'collection_journal', 'days' => (int) ($query['days'] ?? 1)];
        if (isset($query['period'])) {
            $input['chart'] = ['period'=>$query['period'],'zone'=>$query['zone'],'step'=>(int)($query['step']??0)];
            if ($query['period']==='custom') {
                abort_if($query['to'] > now($query['zone'])->format('Y-m-d'), 422);
                $input['chart'] += ['from'=>$query['from'],'to'=>$query['to']];
            }
        }
        if (isset($query['device_id'])) { $input['device_id'] = strtolower($query['device_id']); }
        if (isset($query['before'])) { $input['before'] = (int) $query['before']; }

        $initial = $this->farm($request, $input);
        $last = $request->header('Last-Event-ID', '');
        return response()->stream(function () use ($request, $input, $initial, $last) {
            echo "retry: 2000\n\n";
            for ($tick = 0; $tick < 5; $tick++) {
                if (connection_aborted()) { return; }
                if ($tick === 0) {
                    $data = $initial;
                } else {
                    usleep(2500000);
                    if (connection_aborted()) { return; }
                    try {
                        $data = $this->farm($request, $input);
                    } catch (\Throwable $e) {
                        report($e);
                        echo "event: interrupted\ndata: {}\n\n";
                        if (ob_get_level() > 0) { ob_flush(); }
                        flush();
                        return;
                    }
                }
                $json = json_encode($this->collectionStudioDetails($data), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
                $id = hash('sha256', $json);
                if ($id !== $last) {
                    echo "id: {$id}\nevent: collection\ndata: {$json}\n\n";
                    $last = $id;
                } else {
                    echo ": heartbeat\n\n";
                }
                if (ob_get_level() > 0) { ob_flush(); }
                flush();
            }
        }, 200, ['Content-Type' => 'text/event-stream', 'Cache-Control' => 'private, no-store, no-transform',
            'X-Accel-Buffering' => 'no']);
    }

    public function deviceSessions(Request $request, string $device): StreamedResponse
    {
        abort_unless(self::allowed($request), 403);
        $query = $request->validate(['session_id' => ['required_with:before_batch','uuid'], 'before_batch' => ['sometimes','integer','min:2','max:4294967295']]);
        if (isset($query['before_batch'])) { $query['before_batch']=(int)$query['before_batch']; }
        $input = ['action' => 'device_sessions', 'device_id' => strtolower($device),
            'technical' => self::canDevelop($request), ...$query];
        $initial = $this->farm($request, $input);

        return response()->stream(function () use ($request, $input, $initial) {
            $last = '';
            $data = $initial;
            $emit = static function (string $line): void {
                echo $line;
                if (ob_get_level() > 0) { ob_flush(); }
                flush();
            };
            $emit("retry: 2500\n\n");
            // Bound the lifetime of each PHP worker. Reconnect replays a complete snapshot.
            for ($tick = 0; $tick < 4; $tick++) {
                if (connection_aborted()) { return; }
                if ($tick > 0) {
                    usleep(1500000);
                    if (connection_aborted()) { return; }
                    try {
                        $data = $this->farm($request, $input);
                    } catch (\Throwable $e) {
                        report($e);
                        $emit("event: interrupted\ndata: {}\n\n");
                        return;
                    }
                }
                $json = json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
                $hash = hash('sha256', $json);
                if ($hash !== $last) {
                    $emit("id: ".$hash."\nevent: sessions\ndata: ".$json."\n\n");
                    $last = $hash;
                } else {
                    $emit(": heartbeat\n\n");
                }
            }
            $emit("event: cycle\ndata: {}\n\n");
        }, 200, ['Content-Type' => 'text/event-stream', 'Cache-Control' => 'private, no-store, no-transform',
            'X-Accel-Buffering' => 'no']);
    }

    public function deviceProxy(Request $request, string $device): JsonResponse
    {
        return response()->json($this->farm($request, ['action' => 'exit_show', 'device_id' => strtolower($device)]));
    }

    public function inspectDeviceProxy(Request $request, string $device, string $operation): JsonResponse
    {
        abort_unless(self::allowed($request), 403);
        abort_unless($request->isJson(), 415);
        $version = $request->validate(['expected_proxy_id' => ['required', 'uuid']]);
        $action = match ($operation) {
            'reveal' => 'exit_reveal',
            'check' => 'exit_check',
            default => abort(404),
        };
        $result = $this->farm($request, ['action' => $action, 'device_id' => strtolower($device), ...$version]);

        return response()->json($result)->header('Cache-Control', 'private, no-store');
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
        if ($request->input('type') === 'VALIDATE_GEO' && $request->input('mode') === 'continuous') {
            $intent = $request->validate(['device_id'=>['required','uuid'], 'request_id'=>['required','uuid:4']]);
            return response()->json($this->farm($request,['action'=>'geo_run_start',...$intent]),201);
        }
        if ($request->input('type') === 'VALIDATE_GEO' && in_array($request->input('mode'), ['pause','resume'], true)) {
            $control = $request->validate([
                'device_id'=>['required','uuid'], 'run_id'=>['required','uuid'], 'mode'=>['required','in:pause,resume'],
                'revision'=>['required','integer:strict','min:0','max:4294967294'],
            ]);
            return response()->json($this->farm($request,['action'=>'geo_run_control',...$control]));
        }
        if ($request->input('type') === 'VALIDATE_GEO' && $request->has('scope_sha256')) {
            $geo = $request->validate([
                'device_id' => ['required', 'uuid'], 'request_id' => ['required', 'uuid:4'],
                'scope_sha256' => ['required', 'string', 'regex:/^[a-f0-9]{64}$/D'],
            ]);

            $selected = Cache::get($this->geoSampleKey($request, $geo['scope_sha256']), []);

            return response()->json($this->farm($request, ['action' => 'fresh_geo_submit', ...$geo, 'selected' => $selected]), 201);
        }
        $input = $request->validate([
            'origin_device_id' => ['sometimes', 'uuid'],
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
        return response()->json($this->farm($request, ['action' => 'production_submit', 'type' => 'EVALUATE_VIDEO', ...$request->validate(['origin_device_id' => ['sometimes', 'uuid']])]), 201);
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
