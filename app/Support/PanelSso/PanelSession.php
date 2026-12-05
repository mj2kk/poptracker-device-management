<?php

namespace App\Support\PanelSso;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

final class PanelSession
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! config('panel-sso.enabled') || ! $request->user()) {
            return $next($request);
        }

        $handle = $request->session()->get('sso.handle');
        $userId = (int) $request->user()->getAuthIdentifier();
        if (is_string($handle) && app(IdentityStore::class)->active($handle, $userId)) {
            return $next($request);
        }

        Auth::guard('web')->logoutCurrentDevice();
        $request->session()->invalidate();
        $request->session()->regenerateToken();
        if ($request->expectsJson()) {
            return response()->json(['message' => 'Требуется вход.'], 401);
        }
        if ($request->isMethod('GET') && ! $request->routeIs('login', 'sso.callback')) {
            $request->session()->put('url.intended', $request->fullUrl());
        }

        return BrowserNavigation::to($request, '/login');
    }
}
