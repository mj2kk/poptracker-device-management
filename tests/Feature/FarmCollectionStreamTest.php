<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;
use Tests\TestCase;

class FarmCollectionStreamTest extends TestCase
{
    public function test_journal_requires_an_operator_and_valid_filters(): void
    {
        config(['farm.operator_ids' => '402']);
        Process::fake();
        $url = '/dashboard/phones/collection/stream';
        $this->getJson($url)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id' => 403]))->getJson($url)->assertForbidden();
        $this->actingAs(User::factory()->make(['id' => 402]))->getJson($url.'?days=99')->assertUnprocessable();
        $this->getJson($url.'?device_id=bad')->assertUnprocessable();
        Process::assertNothingRan();
    }

    public function test_pages_validate_access_and_forward_the_fixed_snapshot(): void
    {
        config(['farm.operator_ids'=>'402']);
        $url='/dashboard/phones/collection/rows';
        Process::fake(fn () => Process::result(output: json_encode(['rows'=>[],'page'=>2,'total'=>51])));
        $this->getJson($url)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id'=>403]))->getJson($url)->assertForbidden();
        $this->actingAs(User::factory()->make(['id'=>402]))->getJson($url.'?page=0')->assertUnprocessable();
        $this->getJson($url.'?per_page=500')->assertUnprocessable();
        $this->getJson($url.'?anchor=7')->assertUnprocessable();
        $this->getJson($url.'?as_of=77')->assertUnprocessable();
        $this->getJson('/dashboard/phones/collection/stream?period=custom&zone=Europe%2FMadrid&from=2020-05-01&to=2020-04-30')->assertUnprocessable();
        $this->getJson('/dashboard/phones/collection/stream?period=today&zone=bad')->assertUnprocessable();
        Process::assertNothingRan();
        $this->getJson($url.'?page=2&per_page=50&days=7&device_id=unassigned&anchor=7&as_of=77')
            ->assertOk()->assertJsonPath('page',2);
        Process::assertRan(fn (PendingProcess $p) => json_decode($p->input,true) ===
            ['action'=>'collection_page','days'=>7,'page'=>2,'per_page'=>50,'device_id'=>'unassigned','anchor'=>7,'as_of'=>77]);
    }

    public function test_stream_delivers_changed_stats_and_links_the_completed_studio_observation(): void
    {
        $directory = sys_get_temp_dir().'/farm-journal-cache-'.bin2hex(random_bytes(8));
        config(['farm.operator_ids' => '402', 'cache.default' => 'file', 'cache.stores.file.path' => $directory,
            'cache.serializable_classes' => false]);
        $this->beforeApplicationDestroyed(static fn () => File::deleteDirectory($directory));
        $lookup = \Mockery::mock(\Illuminate\Database\Query\Builder::class);
        DB::shouldReceive('table')->once()->with('poptracker_studio_search_snapshots')->andReturn($lookup);
        $lookup->shouldReceive('whereIn')->with('evidence_path', ['fixture/path'])->andReturnSelf();
        $lookup->shouldReceive('get')->andReturn(collect([(object)['evidence_path'=>'fixture/path','query'=>'Fixture topic',
            'snapshot_key'=>str_repeat('a',64),'window_start'=>'2026-10-01','window_end'=>'2026-10-30']]));
        $reads = 0;
        Process::fake(function () use (&$reads) {
            $count = min(2, ++$reads);
            return Process::result(output: json_encode(['totals'=>['ok'=>$count], 'buckets'=>[], 'phones'=>[],
                'rows'=>[['details'=>['evidence'=>'fixture/path']]], 'more'=>false]));
        });
        $response = $this->actingAs(User::factory()->make(['id' => 402]))
            ->get('/dashboard/phones/collection/stream?days=7&before=8');
        $response->assertOk();
        $this->assertStringStartsWith('text/event-stream', $response->headers->get('Content-Type'));
        $body = $response->streamedContent();
        $this->assertSame(2, substr_count($body, 'event: collection'));
        $this->assertStringContainsString('"ok":2', $body);
        $this->assertSame(2, substr_count($body, 'Fixture topic'));
        $this->assertStringContainsString(': heartbeat', $body);
        Process::assertRan(fn (PendingProcess $p) => json_decode($p->input, true) ===
            ['action'=>'collection_journal','days'=>7,'before'=>8]);
    }
}
