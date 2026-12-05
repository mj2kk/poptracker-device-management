<?php

namespace App\Http\Controllers\Farm;

use App\Support\Farm\FarmAccess;
use App\Support\Farm\FarmGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

/** Изменения назначения проверяют ожидаемую версию, чтобы два оператора не перезаписали друг друга. */
final class DeviceProxyController
{
    public function __construct(private readonly FarmGateway $farm) {}

    public function deviceProxy(Request $request, string $device): JsonResponse
    {
        return response()->json(
            $this->farm->run($request, [
                'action' => 'exit_show',
                'device_id' => strtolower($device),
            ]),
        );
    }

    public function inspectDeviceProxy(
        Request $request,
        string $device,
        string $operation,
    ): JsonResponse {
        abort_unless(FarmAccess::allowed($request), 403);
        abort_unless($request->isJson(), 415);
        $version = $request->validate(['expected_proxy_id' => ['required', 'uuid']]);
        $action = match ($operation) {
            'reveal' => 'exit_reveal',
            'check' => 'exit_check',
            default => abort(404),
        };
        $result = $this->farm->run($request, [
            'action' => $action,
            'device_id' => strtolower($device),
            ...$version,
        ]);

        return response()->json($result)->header('Cache-Control', 'private, no-store');
    }

    public function updateDeviceProxy(Request $request, string $device): JsonResponse
    {
        abort_unless(FarmAccess::allowed($request), 403);
        abort_unless($request->isJson(), 415);
        // The global form middleware trims strings and converts "" to null. For SOCKS
        // credentials spaces are significant, and null explicitly retains a password.
        $input = json_decode($request->getContent(), true);
        $clear = $request->isMethod('delete');
        $rules = [
            'expected_proxy_id' => $clear ? ['required', 'uuid'] : ['present', 'nullable', 'uuid'],
        ];
        if (! $clear) {
            $rules += [
                'host' => ['required', 'string', 'max:253'],
                'port' => ['required', 'integer:strict', 'between:1,65535'],
                'username' => ['present', 'string', 'max:255'],
                'password' => ['present', 'nullable', 'string', 'max:255'],
            ];
        }
        $validator = Validator::make(is_array($input) ? $input : [], $rules);
        if ($validator->fails()) {
            return response()->json(['message' => 'Проверьте параметры прокси.'], 422);
        }

        return response()->json(
            $this->farm->run($request, [
                'action' => $clear ? 'exit_clear' : 'exit_set',
                'device_id' => strtolower($device),
                ...$validator->validated(),
            ]),
        );
    }
}
