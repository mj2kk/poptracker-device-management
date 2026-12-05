<?php

namespace App\Support\PanelSso;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/** Только основной сайт подтверждает личность и продлевает общий вход. */
final class RootSession
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! $request->user()) {
            return $next($request);
        }

        $store = app(IdentityStore::class);
        $handle = $store->rootHandle($request);
        if ($request->isMethod('POST') && $request->routeIs('logout')) {
            $store->revoke($handle);
        } elseif (! $store->registerRootActivity($handle, (int) $request->user()->getAuthIdentifier())) {
            Auth::guard('web')->logoutCurrentDevice();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
            if ($request->expectsJson()) {
                return response()->json(['message' => 'Требуется вход.'], 401);
            }

            return BrowserNavigation::to($request, BrowserNavigation::ROOT.'/');
        }

        return $next($request);
    }
}
