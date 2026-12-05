<?php

namespace App\Support\PanelSso;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

final class PanelLogin
{
    public function start(Request $request): Response
    {
        $state = bin2hex(random_bytes(32));
        $verifier = bin2hex(random_bytes(32));
        $intended = $request->session()->pull('url.intended', '');
        $pending = $request->session()->get('sso.pending', []);
        $pending = array_filter($pending, static fn (array $entry): bool => $entry['until'] >= time());
        $pending = array_slice($pending, -7, preserve_keys: true);
        $pending[$state] = ['verifier' => $verifier, 'path' => $this->localPath($intended), 'until' => time() + 900];
        $request->session()->put('sso.pending', $pending);

        $url = BrowserNavigation::ROOT.'/sso/authorize/'.config('panel-sso.client');
        $query = http_build_query(['state' => $state, 'challenge' => hash('sha256', $verifier)]);

        return BrowserNavigation::to($request, $url.'?'.$query);
    }

    public function callback(Request $request, IdentityStore $store): Response
    {
        $state = $request->query('state');
        $code = $request->query('code');
        foreach ([$state, $code] as $value) {
            abort_unless(is_string($value) && preg_match('/^[a-f0-9]{64}$/D', $value), 400);
        }

        $pending = $request->session()->pull('sso.pending.'.$state);
        if (! $pending || $pending['until'] < time()) {
            return BrowserNavigation::to($request, '/login');
        }

        $grant = $store->redeem(config('panel-sso.client'), $code, $pending['verifier']);
        if (! $grant || ! Auth::guard('web')->loginUsingId($grant['user'])) {
            return BrowserNavigation::to($request, '/login');
        }

        $request->session()->regenerate();
        $request->session()->put('sso.handle', $grant['handle']);

        return BrowserNavigation::to($request, $pending['path']);
    }

    public function logout(Request $request, IdentityStore $store): Response
    {
        $handle = $request->session()->get('sso.handle');
        if (is_string($handle)) {
            $store->revoke($handle);
        }
        Auth::guard('web')->logoutCurrentDevice();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return BrowserNavigation::to($request, BrowserNavigation::ROOT.'/');
    }

    /** Адрес после входа всегда принадлежит панели, параметры фильтров сохраняются. */
    private function localPath(string $url): string
    {
        $home = config('panel-sso.home');
        $path = parse_url($url, PHP_URL_PATH);
        if (! is_string($path) || ($path !== $home && ! str_starts_with($path, $home.'/'))) {
            return $home;
        }

        $query = parse_url($url, PHP_URL_QUERY);

        return $query ? $path.'?'.$query : $path;
    }
}
