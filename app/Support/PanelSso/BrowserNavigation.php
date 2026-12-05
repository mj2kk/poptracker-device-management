<?php

namespace App\Support\PanelSso;

use Illuminate\Http\Request;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;

final class BrowserNavigation
{
    public const ROOT = 'https://7s-01d.online';

    public const CALLBACKS = [
        'farm' => 'https://farm.7s-01d.online/sso/callback',
        'hypefeed' => 'https://hypefeed.7s-01d.online/sso/callback',
    ];

    public static function to(Request $request, string $url): Response
    {
        if ($request->header('X-Inertia')) {
            $response = Inertia::location($url);
        } else {
            $response = redirect()->away($url, 303);
        }

        $response->headers->set('Cache-Control', 'private, no-store');
        $response->headers->set('Referrer-Policy', 'no-referrer');

        return $response;
    }
}
