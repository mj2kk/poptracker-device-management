<?php

namespace App\Services\Collection;

use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/** По пути доказательства добавляет в журнал Farm название и период запроса Studio. */
final class StudioJournalDetails
{
    public function attach(array $snapshot): array
    {
        if (empty($snapshot['rows'])) {
            return $snapshot;
        }
        $paths = [];
        foreach ($snapshot['rows'] as $row) {
            $path = $row['details']['evidence'] ?? null;
            if (is_string($path) && $path !== '') {
                $paths[] = $path;
            }
        }
        $paths = array_unique($paths);
        if (! $paths) {
            return $snapshot;
        }
        sort($paths);
        try {
            $records = Cache::remember(
                'farm:studio-journal:v2:'.hash('sha256', implode('|', $paths)),
                60,
                static fn () => DB::table('poptracker_studio_search_snapshots')
                    ->whereIn('evidence_path', $paths)
                    ->get(['evidence_path', 'query', 'snapshot_key', 'window_start', 'window_end'])
                    ->mapWithKeys(
                        static fn (object $record) => [
                            $record->evidence_path => [
                                'query' => $record->query,
                                'period' => $record->window_start.' — '.$record->window_end,
                                'snapshot_key' => $record->snapshot_key,
                            ],
                        ],
                    )
                    ->all(),
            );
        } catch (QueryException $e) {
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
}
