<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class FarmDashboardTest extends TestCase
{
    public function test_operator_can_request_one_publication_link_for_a_named_device(): void
    {
        config(['farm.operator_ids' => '402', 'farm.developer_ids' => '']);
        $path = '/dashboard/phones/production/jobs';
        $device = (string) Str::uuid();
        $requestId = (string) Str::uuid();
        $task = (string) Str::uuid();
        $input = ['type' => 'PUBLICATION_LINK_V1', 'device_id' => $device, 'request_id' => $requestId, 'username' => 'clementdladla1'];
        Process::fake(fn () => Process::result(output: json_encode(['task_id' => $task])));
        $this->postJson($path, $input)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id' => 403]))->postJson($path, $input)->assertForbidden();
        $this->actingAs(User::factory()->make(['id' => 402]));
        foreach (['', '@user', 'user.', str_repeat('a', 25), 'https://example.org'] as $bad) {
            $this->postJson($path, ['username' => $bad] + $input)->assertUnprocessable()->assertJsonValidationErrors('username');
        }
        $this->postJson($path, ['device_id' => 'any'] + $input)->assertUnprocessable()->assertJsonValidationErrors('device_id');
        $this->postJson($path, ['request_id' => 'x'] + $input)->assertUnprocessable()->assertJsonValidationErrors('request_id');
        Process::assertNothingRan();
        $this->postJson($path, $input + ['url' => 'https://example.org'])->assertCreated()->assertExactJson(['task_id' => $task]);
        Process::assertRan(fn (PendingProcess $p) => json_decode($p->input, true) === [
            'action' => 'publication_link_start', 'device_id' => $device, 'request_id' => $requestId, 'username' => 'clementdladla1',
        ]);
    }

    public function test_operator_controls_publication_runs_without_supplying_candidate_authors(): void
    {
        config(['farm.operator_ids' => '402', 'farm.developer_ids' => '']);
        $device = (string) Str::uuid();
        $id = (string) Str::uuid();
        $url = '/dashboard/phones/production/jobs';
        $base = ['type' => 'PUBLICATION_LINK_V1', 'device_id' => $device];
        $start = $base + ['mode' => 'continuous', 'request_id' => $id];
        $pause = $base + ['mode' => 'pause', 'run_id' => $id, 'revision' => 0];
        Process::fake(fn () => Process::result(output: json_encode(['run_id' => $id, 'state' => 'running', 'revision' => 0])));
        $this->postJson($url, $start)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id' => 403]))->postJson($url, $pause)->assertForbidden();
        $this->actingAs(User::factory()->make(['id' => 402]));
        $this->postJson($url, ['request_id' => 'invalid'] + $start)->assertUnprocessable();
        $this->postJson($url, ['run_id' => 'invalid'] + $pause)->assertUnprocessable();
        $this->postJson($url, ['revision' => -1] + $pause)->assertUnprocessable();
        Process::assertNothingRan();
        $this->postJson($url, $start + ['username' => 'unused'])->assertCreated()->assertJsonPath('run_id', $id);
        Process::assertRan(fn (PendingProcess $p) => json_decode($p->input, true) === [
            'action' => 'publication_run_start', 'device_id' => $device, 'request_id' => $id,
        ]);
        foreach (['pause', 'resume'] as $mode) {
            $this->postJson($url, ['mode' => $mode] + $pause)->assertOk();
            Process::assertRan(fn (PendingProcess $p) => json_decode($p->input, true) === [
                'action' => 'publication_run_control', 'device_id' => $device, 'run_id' => $id,
                'mode' => $mode, 'revision' => 0,
            ]);
        }
    }

    public function test_weekly_publications_use_server_catalog_and_a_separate_run_control(): void
    {
        config(['farm.operator_ids' => '402', 'farm.developer_ids' => '']);
        $path = '/dashboard/phones/production/jobs';
        $device = (string) Str::uuid();
        $id = (string) Str::uuid();
        $input = ['device_id' => $device, 'type' => 'AUTHOR_PUBLICATIONS_V1'];
        $start = $input + ['mode' => 'continuous', 'request_id' => $id];
        Process::fake(fn () => Process::result(output: json_encode(['run_id' => $id, 'state' => 'running', 'revision' => 0])));
        $this->postJson($path, $start)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id' => 402]));
        $this->postJson($path, $start + ['username'=>'injected', 'window_start'=>0])->assertCreated()->assertJsonPath('run_id', $id);
        Process::assertRan(fn (PendingProcess $p) => json_decode($p->input, true) === [
            'action' => 'week_publication_run_start', 'device_id' => $device, 'request_id' => $id,
        ]);
        foreach (['pause', 'resume'] as $mode) {
            $this->postJson($path, $input + ['mode'=>$mode, 'run_id'=>$id, 'revision'=>1])->assertOk();
            Process::assertRan(fn (PendingProcess $p) => json_decode($p->input, true) === [
                'action' => 'week_publication_run_control', 'device_id'=>$device, 'run_id'=>$id, 'mode'=>$mode, 'revision'=>1,
            ]);
        }
    }

    public function test_enrollment_reveal_requires_technical_access_and_is_not_cached(): void
    {
        config(['farm.operator_ids'=>'401,402','farm.developer_ids'=>'402']);
        $id=(string)Str::uuid();
        $url='/dashboard/phones/devices/'.$id.'/enrollment/reveal';
        $body=['code'=>'1234567890ABCDEF','expires_at'=>'2030-01-01T12:00:00Z'];
        Process::fake(fn()=>Process::result(output:json_encode($body)));
        $this->postJson($url)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id'=>401]))->postJson($url)->assertForbidden();
        Process::assertNothingRan();
        $r=$this->actingAs(User::factory()->make(['id'=>402]))->postJson($url)->assertOk()->assertExactJson($body);
        $this->assertStringContainsString('no-store',$r->headers->get('Cache-Control'));
        Process::assertRan(fn(PendingProcess $p)=>json_decode($p->input,true)===['action'=>'enrollment_reveal','device_id'=>$id]);
    }

    public function test_operator_starts_continuous_geo_without_a_preview_or_client_supplied_authors(): void
    {
        config(['farm.operator_ids'=>'402']);
        $device=(string)Str::uuid();
        $id=(string)Str::uuid();
        Process::fake(fn()=>Process::result(output:json_encode(['run_id'=>$id,'status'=>'running'])));
        $data=['device_id'=>$device,'request_id'=>$id,'type'=>'VALIDATE_GEO','mode'=>'continuous','selected'=>['untrusted']];
        $this->postJson('/dashboard/phones/production/jobs',$data)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id'=>402]))->postJson('/dashboard/phones/production/jobs',$data)
            ->assertCreated()->assertJsonPath('run_id',$id);
        Process::assertRan(fn(PendingProcess $p)=>json_decode($p->input,true)===['action'=>'geo_run_start','device_id'=>$device,'request_id'=>$id]);
    }

    public function test_pausing_and_resuming_use_the_device_session_and_revision(): void
    {
        config(['farm.operator_ids'=>'402']);
        $device=(string)Str::uuid();
        $id=(string)Str::uuid();
        Process::fake(fn()=>Process::result(output:json_encode(['run_id'=>$id,'state'=>'paused','revision'=>1])));
        $url='/dashboard/phones/production/jobs';
        $data=['device_id'=>$device,'run_id'=>$id,'revision'=>0,'type'=>'VALIDATE_GEO','mode'=>'pause'];
        $this->postJson($url,$data)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id'=>403]))->postJson($url,$data)->assertForbidden();
        $this->actingAs(User::factory()->make(['id'=>402]));
        $this->postJson($url,['revision'=>-1]+$data)->assertUnprocessable();
        foreach (['pause','resume'] as $mode) {
            $this->postJson($url,['mode'=>$mode]+$data)->assertOk()->assertJsonPath('run_id',$id);
            Process::assertRan(fn(PendingProcess $p)=>json_decode($p->input,true)===
                ['action'=>'geo_run_control','device_id'=>$device,'run_id'=>$id,'mode'=>$mode,'revision'=>0]);
        }
    }

    public function test_session_stream_is_device_scoped_and_uses_server_permissions(): void
    {
        $device = (string) Str::uuid();
        $session = (string) Str::uuid();
        $url = "/dashboard/phones/devices/$device/sessions";
        config(['farm.operator_ids' => '401,402', 'farm.developer_ids' => '401']);
        $polls=0;
        Process::fake(function () use (&$polls) {
            $polls++;
            return Process::result(output: json_encode(['sessions'=>[], 'selected'=>['status'=>$polls===1?'queued':'succeeded'], 'proxy_ready'=>null]));
        });
        $this->getJson($url)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id' => 403]))->getJson($url)->assertForbidden();
        $this->actingAs(User::factory()->make(['id' => 402]))->getJson($url.'?session_id=invalid')->assertUnprocessable();
        Process::assertNothingRan();
        $res = $this->get($url.'?technical=1&session_id='.$session)->assertOk()
            ->assertHeader('Content-Type','text/event-stream; charset=UTF-8')->assertHeader('X-Accel-Buffering','no');
        Process::assertRan(fn (PendingProcess $p) => json_decode($p->input,true) ===
            ['action'=>'device_sessions','device_id'=>$device,'technical'=>false,'session_id'=>$session]);
        $stream='';
        ob_start(static function (string $chunk) use (&$stream): string { $stream.=$chunk; return ''; },1);
        try { ($res->baseResponse->getCallback())(); }
        finally { ob_end_clean(); }
        $this->assertSame(2,substr_count($stream,'event: sessions'));
        $this->assertStringContainsString('"status":"queued"',$stream);
        $this->assertStringContainsString('"status":"succeeded"',$stream);
        $this->assertStringContainsString('event: cycle',$stream);
    }

    public function test_proxy_management_checks_roles_and_forwards_exact_versioned_credentials(): void
    {
        $device = (string) Str::uuid();
        $version = (string) Str::uuid();
        $url = "/dashboard/phones/devices/$device/proxy";
        $input = ['host' => 'proxy.example', 'port' => 1080, 'username' => ' user ', 'password' => ' secret ', 'expected_proxy_id' => null];
        config(['farm.operator_ids' => '401,402', 'farm.developer_ids' => '401']);
        Process::fake(fn () => Process::result(output: json_encode(['proxy_id' => $version])));
        $this->getJson($url)->assertUnauthorized();
        $this->putJson($url, $input)->assertUnauthorized();
        $this->deleteJson($url, ['expected_proxy_id' => $version])->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id' => 403]))->getJson($url)->assertForbidden();
        $this->putJson($url, $input)->assertForbidden();
        $this->deleteJson($url, ['expected_proxy_id' => $version])->assertForbidden();
        $this->actingAs(User::factory()->make(['id' => 402]));
        $this->putJson($url, array_replace($input, ['port' => 0]))->assertUnprocessable();
        $this->putJson($url, array_diff_key($input, ['expected_proxy_id' => 1]))->assertUnprocessable();
        $this->deleteJson($url, ['expected_proxy_id' => null])->assertUnprocessable();
        Process::assertNothingRan();
        foreach ([$input, array_replace($input, ['expected_proxy_id' => $version, 'password' => null]),
            array_replace($input, ['username' => '', 'password' => ''])] as $payload) {
            $this->putJson($url, $payload)->assertOk()->assertExactJson(['proxy_id' => $version]);
            Process::assertRan(function (PendingProcess $process) use ($device, $payload) {
                $command = $process->command;
                $args = json_decode($process->input, true);
                return is_array($command) && end($command) === '/PopTracker Farm/server/bin/dashboard.php'
                    && $args['action'] === 'exit_set' && $args['device_id'] === $device
                    && $args['password'] === $payload['password'] && $args['username'] === $payload['username']
                    && $args['expected_proxy_id'] === $payload['expected_proxy_id'];
            });
        }
        $this->deleteJson($url, ['expected_proxy_id' => $version])->assertOk();
        Process::assertRan(fn (PendingProcess $p) => json_decode($p->input, true) ===
            ['action' => 'exit_clear', 'device_id' => $device, 'expected_proxy_id' => $version]);
    }

    public function test_proxy_details_are_readable_by_both_operator_roles(): void
    {
        $device = (string) Str::uuid();
        $url = "/dashboard/phones/devices/$device/proxy";
        config(['farm.operator_ids' => '401,402', 'farm.developer_ids' => '401']);
        $proxy = ['proxy_id' => (string) Str::uuid(), 'host' => 'proxy.example', 'port' => 1080, 'username' => 'test', 'ready' => false];
        Process::fake(fn () => Process::result(output: json_encode(['proxy' => $proxy])));
        $this->actingAs(User::factory()->make(['id' => 402]))->getJson($url)
            ->assertOk()->assertExactJson(['proxy' => $proxy]);
        $this->actingAs(User::factory()->make(['id' => 401]))->getJson($url)->assertOk()->assertExactJson(['proxy' => $proxy]);
    }

    public function test_guest_must_sign_in_for_both_collection_and_technical_operations(): void
    {
        $this->get('/dashboard/phones')->assertRedirect('/');
        $this->getJson('/dashboard/phones/production')->assertUnauthorized();
        $this->postJson('/dashboard/phones/production/jobs')->assertUnauthorized();
        $this->postJson('/dashboard/phones/production/evaluations')->assertUnauthorized();
        $this->postJson('/dashboard/phones/production/queue')->assertUnauthorized();
        $this->postJson('/dashboard/phones/production/jobs/'.Str::uuid().'/cancel')->assertUnauthorized();
        $this->getJson('/dashboard/phones/snapshot')->assertUnauthorized();
        $this->postJson('/dashboard/phones/tasks')->assertUnauthorized();
    }

    public function test_developer_id_without_operator_access_cannot_manage_the_farm(): void
    {
        config(['farm.operator_ids' => '401', 'farm.developer_ids' => '402']);
        $this->actingAs(User::factory()->make(['id' => 402]));

        $this->get('/dashboard')->assertOk()->assertInertia(fn (AssertableInertia $page) => $page->where('farmOperator', false));
        $this->get('/dashboard/phones')->assertForbidden();
        $this->getJson('/dashboard/phones/production')->assertForbidden();
        $this->postJson('/dashboard/phones/production/jobs', ['type' => 'IMPORT_FEED'])->assertForbidden();
        $this->postJson('/dashboard/phones/production/evaluations')->assertForbidden();
        $this->postJson('/dashboard/phones/production/queue', ['paused' => true])->assertForbidden();
        $this->postJson('/dashboard/phones/production/jobs/'.Str::uuid().'/cancel')->assertForbidden();
        $this->getJson('/dashboard/phones/snapshot')->assertForbidden();
        $this->postJson('/dashboard/phones/tasks')->assertForbidden();
    }

    public function test_production_operator_can_open_collection_but_cannot_use_technical_tools(): void
    {
        config(['farm.operator_ids' => '401, 402', 'farm.developer_ids' => '401']);
        $this->actingAs(User::factory()->make(['id' => 402]));

        $this->get('/dashboard')->assertInertia(fn (AssertableInertia $page) => $page->where('farmOperator', true));
        $this->get('/dashboard/phones')->assertOk()->assertInertia(fn (AssertableInertia $page) => $page->component('farm-dashboard')->where('canDevelop', false));
        $this->getJson('/dashboard/phones/snapshot')->assertForbidden();
        $this->postJson('/dashboard/phones/tasks', ['target' => 'any', 'type' => 'PING', 'payload' => []])->assertForbidden();

        $this->postJson('/dashboard/phones/production/jobs', ['type' => 'PING'])->assertUnprocessable()->assertJsonValidationErrors('type');
        $this->postJson('/dashboard/phones/production/jobs', ['type' => 'EVALUATE_VIDEO'])->assertUnprocessable()->assertJsonValidationErrors('type');
        $this->postJson('/dashboard/phones/production/queue', ['paused' => 'arbitrary'])->assertUnprocessable()->assertJsonValidationErrors('paused');
        $this->getJson('/dashboard/phones/production?type[]=INVALID')->assertUnprocessable()->assertJsonValidationErrors('type');
        $this->postJson('/dashboard/phones/production/jobs/non-uuid/cancel')->assertNotFound();
    }

    public function test_geo_preview_is_operator_only_and_cannot_create_a_task(): void
    {
        $url = '/dashboard/phones/production?type=VALIDATE_GEO&preview=geo';
        config(['farm.operator_ids' => '401']);
        $this->getJson($url)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id' => 402]))->getJson($url)->assertForbidden();
        $this->actingAs(User::factory()->make(['id' => 401]));
        $this->getJson('/dashboard/phones/production?type=IMPORT_FEED&preview=geo')->assertUnprocessable();
        Process::fake(fn () => Process::result(output: '{"targets":[],"controls":[]}'));
        $this->getJson($url)->assertOk()->assertExactJson(['targets' => [], 'controls' => []]);
        Process::assertRan(fn (PendingProcess $process) => json_decode($process->input, true) === ['action' => 'geo_preview', 'previous' => []]);
    }

    public function test_fresh_geo_submission_uses_only_the_prepared_scope_and_operator_device(): void
    {
        config(['farm.operator_ids' => '401']);
        $url = '/dashboard/phones/production/jobs';
        $geo = ['device_id' => (string) Str::uuid(), 'request_id' => (string) Str::uuid(), 'scope_sha256' => str_repeat('a', 64)];
        $input = ['type' => 'VALIDATE_GEO'] + $geo;
        $selected = ['7710000000000000001', '7710000000000000002'];
        Process::fake(function (PendingProcess $process) use ($selected, $geo) {
            $input = json_decode($process->input, true);

            return Process::result(output: json_encode($input['action'] === 'geo_preview'
                ? ['scope_sha256' => $geo['scope_sha256'], 'targets' => array_map(fn ($uid) => ['author_uid' => $uid], $selected)]
                : ['status' => 'queued']));
        });
        $this->postJson($url, $input)->assertUnauthorized();
        $this->actingAs(User::factory()->make(['id' => 402]))->postJson($url, $input)->assertForbidden();
        $this->actingAs(User::factory()->make(['id' => 401]));
        $this->postJson($url, ['scope_sha256' => 'bad'] + $input)->assertUnprocessable();
        Process::assertNothingRan();
        $preview = '/dashboard/phones/production?type=VALIDATE_GEO&preview=geo';
        $this->getJson($preview)->assertOk();
        $this->getJson($preview.'&previous_scope='.$geo['scope_sha256'])->assertOk();
        Process::assertRan(fn (PendingProcess $process) => json_decode($process->input, true) === ['action' => 'geo_preview', 'previous' => $selected]);
        $this->postJson($url, $input + ['selected' => ['injected']])->assertCreated();
        Process::assertRan(fn (PendingProcess $process) => json_decode($process->input, true) === ['action' => 'fresh_geo_submit', ...$geo, 'selected' => $selected]);
    }

    public function test_developer_with_operator_access_can_use_the_existing_technical_form(): void
    {
        config(['farm.operator_ids' => '401, 402', 'farm.developer_ids' => '402']);
        $this->actingAs(User::factory()->make(['id' => 402]));

        $this->get('/dashboard/phones')->assertOk()->assertInertia(fn (AssertableInertia $page) => $page->component('farm-dashboard')->where('canDevelop', true));
        $this->postJson('/dashboard/phones/tasks', ['payload' => 'wrong shape'])->assertUnprocessable()->assertJsonValidationErrors(['target', 'type', 'payload']);
    }

    public function test_apify_fields_are_accepted_together_only_for_feed_and_forwarded_to_the_queue(): void
    {
        config(['farm.operator_ids' => '401']);
        $this->actingAs(User::factory()->make(['id' => 401]));
        Process::fake(fn () => Process::result(output: '{"queued":1}'));
        $path = '/dashboard/phones/production/jobs';
        $id = (string) Str::uuid();
        $feed = ['type' => 'IMPORT_FEED'];
        $this->postJson($path, $feed + ['source' => 'apify'])->assertUnprocessable()->assertJsonValidationErrors('request_id');
        $this->postJson($path, $feed + ['request_id' => $id])->assertUnprocessable()->assertJsonValidationErrors('source');
        $this->postJson($path, $feed + ['source' => 'apify', 'request_id' => 'invalid'])->assertUnprocessable()->assertJsonValidationErrors('request_id');
        $this->postJson($path, $feed + ['source' => 'other', 'request_id' => $id])->assertUnprocessable()->assertJsonValidationErrors('source');
        $this->postJson($path, ['type' => 'REFRESH_METRICS', 'source' => 'apify', 'request_id' => $id])->assertUnprocessable()->assertJsonValidationErrors(['source', 'request_id']);
        Process::assertNothingRan();
        $apify = $feed + ['source' => 'apify', 'request_id' => $id];
        foreach ([$feed, $apify, $apify + ['requested_count' => 10000, 'max_charge_cents' => 1000]] as $payload) {
            $this->postJson($path, $payload)->assertCreated()->assertJsonPath('queued', 1);
            Process::assertRan(fn (PendingProcess $process) => json_decode($process->input, true) === ['action' => 'production_submit', ...$payload]);
        }
    }

    public function test_feed_budget_is_a_pair_of_integers_only_for_apify(): void
    {
        config(['farm.operator_ids' => '401']);
        $this->actingAs(User::factory()->make(['id' => 401]));
        Process::fake();
        $path = '/dashboard/phones/production/jobs';
        $feed = ['type' => 'IMPORT_FEED', 'source' => 'apify', 'request_id' => (string) Str::uuid()];
        $budget = ['requested_count' => 100, 'max_charge_cents' => 10];
        foreach ([['type' => 'IMPORT_FEED'], ['type' => 'COLLECT_COMMENTS']] as $command) {
            $this->postJson($path, $command + $budget)->assertUnprocessable()->assertJsonValidationErrors(array_keys($budget));
        }
        foreach ($budget as $field => $value) {
            $this->postJson($path, $feed + array_diff_key($budget, [$field => $value]))->assertUnprocessable()->assertJsonValidationErrors($field);
        }
        foreach ([99, 10001, 512.5, true, '500'] as $count) {
            $this->postJson($path, $feed + ['requested_count' => $count] + $budget)->assertUnprocessable()->assertJsonValidationErrors('requested_count');
        }
        foreach ([0, -1, 1.5, true, '10'] as $cents) {
            $this->postJson($path, $feed + ['max_charge_cents' => $cents] + $budget)->assertUnprocessable()->assertJsonValidationErrors('max_charge_cents');
        }
        Process::assertNothingRan();
    }
}
