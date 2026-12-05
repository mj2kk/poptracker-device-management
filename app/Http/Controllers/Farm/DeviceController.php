<?php

namespace App\Http\Controllers\Farm;

use App\Support\Farm\FarmAccess;
use App\Support\Farm\FarmGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Регистрация устройства и поток обновлений его сессии имеют отдельные права. */
final class DeviceController
{
    public function __construct(private readonly FarmGateway $farm) {}

    public function revealEnrollment(Request $request, string $device): JsonResponse
    {
        abort_unless(FarmAccess::canDevelop($request), 403);
        $receipt = $this->farm->run($request, [
            'action' => 'enrollment_reveal',
            'device_id' => strtolower($device),
        ]);

        return response()
            ->json(['code' => $receipt['code'], 'expires_at' => $receipt['expires_at']])
            ->header('Cache-Control', 'private, no-store');
    }

    public function deviceSessions(Request $request, string $device): StreamedResponse
    {
        abort_unless(FarmAccess::allowed($request), 403);
        $query = $request->validate([
            'session_id' => ['required_with:before_batch', 'uuid'],
            'before_batch' => ['sometimes', 'integer', 'min:2', 'max:4294967295'],
        ]);
        if (isset($query['before_batch'])) {
            $query['before_batch'] = (int) $query['before_batch'];
        }
        $input = [
            'action' => 'device_sessions',
            'device_id' => strtolower($device),
            'technical' => FarmAccess::canDevelop($request),
            ...$query,
        ];
        $initial = $this->farm->run($request, $input);

        return response()->stream(
            function () use ($request, $input, $initial) {
                $last = '';
                $data = $initial;
                $emit = static function (string $line): void {
                    echo $line;
                    if (ob_get_level() > 0) {
                        ob_flush();
                    }
                    flush();
                };
                $emit("retry: 2500\n\n");
                // Bound the lifetime of each PHP worker. Reconnect replays a complete snapshot.
                for ($tick = 0; $tick < 4; $tick++) {
                    if (connection_aborted()) {
                        return;
                    }
                    if ($tick > 0) {
                        usleep(1500000);
                        if (connection_aborted()) {
                            return;
                        }
                        try {
                            $data = $this->farm->run($request, $input);
                        } catch (\Throwable $e) {
                            report($e);
                            $emit("event: interrupted\ndata: {}\n\n");

                            return;
                        }
                    }
                    $json = json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
                    $hash = hash('sha256', $json);
                    if ($hash !== $last) {
                        $emit('id: '.$hash."\nevent: sessions\ndata: ".$json."\n\n");
                        $last = $hash;
                    } else {
                        $emit(": heartbeat\n\n");
                    }
                }
                $emit("event: cycle\ndata: {}\n\n");
            },
            200,
            [
                'Content-Type' => 'text/event-stream',
                'Cache-Control' => 'private, no-store, no-transform',
                'X-Accel-Buffering' => 'no',
            ],
        );
    }
}
