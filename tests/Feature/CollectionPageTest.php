<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

final class CollectionPageTest extends TestCase
{
    public function test_operator_reads_a_page_with_studio_context_and_a_stable_anchor(): void
    {
        config(['farm.operator_ids' => '42']);
        $this->actingAs(User::factory()->make(['id' => 42]));
        Schema::create('poptracker_studio_search_snapshots', function (Blueprint $table): void {
            $table->string('evidence_path')->primary();
            $table->string('query');
            $table->string('snapshot_key');
            $table->date('window_start');
            $table->date('window_end');
        });
        DB::table('poptracker_studio_search_snapshots')->insert([
            'evidence_path' => 'sample', 'query' => 'example', 'snapshot_key' => 'key',
            'window_start' => '2026-11-01', 'window_end' => '2026-11-30',
        ]);
        Process::fake(fn () => Process::result(output: json_encode([
            'rows' => [['details' => ['evidence' => 'sample']], ['details' => ['evidence' => 'unknown']]],
        ])));

        $this->getJson('/dashboard/phones/collection/rows?days=7&page=2&per_page=20&anchor=4&as_of=100')
            ->assertOk()
            ->assertJsonPath('rows.0.details.query', 'example')
            ->assertJsonPath('rows.0.details.period', '2026-11-01 — 2026-11-30')
            ->assertJsonPath('rows.1.details', ['evidence' => 'unknown']);

        Process::assertRan(fn (PendingProcess $process) => json_decode($process->input, true) === [
            'action' => 'collection_page', 'days' => 7, 'page' => 2, 'per_page' => 20,
            'anchor' => 4, 'as_of' => 100,
        ]);
    }

    public function test_invalid_or_unauthorized_requests_do_not_reach_the_farm(): void
    {
        config(['farm.operator_ids' => '42']);
        Process::fake();
        $url = '/dashboard/phones/collection/rows?anchor=4';
        $this->actingAs(User::factory()->make(['id' => 7]))->getJson($url)->assertForbidden();
        $this->actingAs(User::factory()->make(['id' => 42]))->getJson($url)->assertUnprocessable();
        Process::assertNothingRan();
    }
}
