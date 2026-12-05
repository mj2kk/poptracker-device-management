<?php

namespace Tests\Feature;

use App\Support\PanelSso\IdentityStore;
use App\Support\PanelSso\PanelLogin;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Facades\File;
use Tests\TestCase;

final class PanelSsoTest extends TestCase
{
    private string $directory;

    protected function setUp(): void
    {
        parent::setUp();
        $this->directory = sys_get_temp_dir().'/farm-sso-test-'.bin2hex(random_bytes(12));
        config(['panel-sso.directory' => $this->directory]);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->directory);
        parent::tearDown();
    }

    public function test_a_code_is_bound_to_the_panel_and_browser_and_consumed_once(): void
    {
        $store = app(IdentityStore::class);
        $handle = bin2hex(random_bytes(32));
        $verifier = bin2hex(random_bytes(32));
        $this->assertTrue($store->registerRootActivity($handle, 13));
        $code = $store->issue('farm', hash('sha256', $verifier), $handle, 13);

        $this->assertNull($store->redeem('hypefeed', $code, $verifier));
        $this->assertNull($store->redeem('farm', $code, bin2hex(random_bytes(32))));
        $this->assertSame(13, $store->redeem('farm', $code, $verifier)['user']);
        $this->assertNull($store->redeem('farm', $code, $verifier));
    }

    public function test_logout_invalidates_local_grants_outstanding_codes_and_concurrent_refreshes(): void
    {
        $store = app(IdentityStore::class);
        $handle = bin2hex(random_bytes(32));
        $verifier = bin2hex(random_bytes(32));
        $store->registerRootActivity($handle, 13);
        $this->assertFalse($store->active($handle, 14));
        $code = $store->issue('farm', hash('sha256', $verifier), $handle, 13);

        $store->revoke($handle);
        $this->assertFalse($store->active($handle, 13));
        $this->assertFalse($store->registerRootActivity($handle, 13));
        $this->assertNull($store->redeem('farm', $code, $verifier));
    }

    public function test_the_login_challenge_preserves_only_a_panel_path(): void
    {
        $session = new Store('test', new ArraySessionHandler(120));
        $request = Request::create('https://farm.7s-01d.online/login');
        $request->setLaravelSession($session);
        foreach ([
            'https://farm.7s-01d.online/dashboard/phones?tab=events' => '/dashboard/phones?tab=events',
            'https://example.com/elsewhere' => '/dashboard/phones',
        ] as $intended => $expected) {
            $session->put('url.intended', $intended);
            $response = app(PanelLogin::class)->start($request);
            $url = $response->headers->get('Location');
            $this->assertSame('7s-01d.online', parse_url($url, PHP_URL_HOST));
            parse_str(parse_url($url, PHP_URL_QUERY), $query);
            $saved = $session->get('sso.pending.'.$query['state']);
            $this->assertSame($expected, $saved['path']);
            $this->assertSame(hash('sha256', $saved['verifier']), $query['challenge']);
        }
    }
}
