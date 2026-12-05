<?php

namespace App\Http\Controllers\Farm;

use App\Http\Requests\Collection\CollectionPageRequest;
use App\Http\Requests\Collection\CollectionStreamRequest;
use App\Services\Collection\StudioJournalDetails;
use App\Support\Farm\FarmGateway;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Выдаёт страницы журнала и отправляет изменения графика по SSE. */
final class CollectionController
{
    public function __construct(
        private readonly FarmGateway $farm,
        private readonly StudioJournalDetails $studio,
    ) {}

    public function collectionPage(CollectionPageRequest $request): JsonResponse
    {
        $query = $request->validated();
        $input = [
            'action' => 'collection_page',
            'days' => (int) ($query['days'] ?? 1),
            'page' => (int) ($query['page'] ?? 1),
            'per_page' => (int) ($query['per_page'] ?? 20),
        ];
        if (isset($query['device_id'])) {
            $input['device_id'] = strtolower($query['device_id']);
        }
        if (isset($query['anchor'])) {
            $input += ['anchor' => (int) $query['anchor'], 'as_of' => (int) $query['as_of']];
        }

        return response()
            ->json($this->studio->attach($this->farm->run($request, $input)))
            ->header('Cache-Control', 'private, no-store');
    }

    public function collectionStream(CollectionStreamRequest $request): StreamedResponse
    {
        $query = $request->validated();
        $input = ['action' => 'collection_journal', 'days' => (int) ($query['days'] ?? 1)];
        if (isset($query['period'])) {
            $input['chart'] = [
                'period' => $query['period'],
                'zone' => $query['zone'],
                'step' => (int) ($query['step'] ?? 0),
            ];
            if ($query['period'] === 'custom') {
                abort_if($query['to'] > now($query['zone'])->format('Y-m-d'), 422);
                $input['chart'] += ['from' => $query['from'], 'to' => $query['to']];
            }
        }
        if (isset($query['device_id'])) {
            $input['device_id'] = strtolower($query['device_id']);
        }
        if (isset($query['before'])) {
            $input['before'] = (int) $query['before'];
        }

        $initial = $this->farm->run($request, $input);
        $last = $request->header('Last-Event-ID', '');

        return response()->stream(
            function () use ($request, $input, $initial, $last) {
                echo "retry: 2000\n\n";
                for ($tick = 0; $tick < 5; $tick++) {
                    if (connection_aborted()) {
                        return;
                    }
                    if ($tick === 0) {
                        $data = $initial;
                    } else {
                        usleep(2500000);
                        if (connection_aborted()) {
                            return;
                        }
                        try {
                            $data = $this->farm->run($request, $input);
                        } catch (\Throwable $e) {
                            report($e);
                            echo "event: interrupted\ndata: {}\n\n";
                            if (ob_get_level() > 0) {
                                ob_flush();
                            }
                            flush();

                            return;
                        }
                    }
                    $json = json_encode(
                        $this->studio->attach($data),
                        JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE,
                    );
                    $id = hash('sha256', $json);
                    if ($id !== $last) {
                        echo "id: {$id}\nevent: collection\ndata: {$json}\n\n";
                        $last = $id;
                    } else {
                        echo ": heartbeat\n\n";
                    }
                    if (ob_get_level() > 0) {
                        ob_flush();
                    }
                    flush();
                }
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
