<?php

namespace App\Support\Farm;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Process;

/** Единая точка вызова серверной CLI Farm. Аргументы передаются через JSON в stdin. */
final class FarmGateway
{
    public function run(Request $request, array $input): array
    {
        abort_unless(FarmAccess::allowed($request), 403);
        // Проверка прокси ждёт сетевой ответ. Остальные команды обращаются к локальному процессу.
        $timeoutSeconds = $input['action'] === 'exit_check' ? 23 : 14;
        $payload = json_encode($input, JSON_THROW_ON_ERROR);
        $process = Process::timeout($timeoutSeconds)
            ->input($payload)
            ->run([
                '/usr/bin/sudo',
                '-n',
                '-u',
                'popfarm',
                '--',
                '/usr/bin/php',
                '/PopTracker Farm/server/bin/dashboard.php',
            ]);
        $data = json_decode($process->output(), true);
        if ($process->exitCode() === 2 && isset($data['status'])) {
            if (($data['error'] ?? '') === 'exit_changed') {
                abort(409, 'Назначение прокси уже изменилось. Загрузите текущие настройки.');
            }
            $status = $data['status'];
            if ($status === 409) {
                abort(409, $data['error'] ?? 'Команда недоступна.');
            }
            if ($status === 404) {
                abort(404, 'Проверьте устройство и параметры задания.');
            }
            abort(422, 'Проверьте устройство и параметры задания.');
        }
        abort_unless($process->successful() && is_array($data), 503, 'Farm временно недоступна.');

        return $data;
    }
}
