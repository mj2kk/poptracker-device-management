<?php

namespace App\Support\PanelSso;

use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class AuthorizePanel
{
    public function __invoke(Request $request, string $client, IdentityStore $store): Response
    {
        $callback = BrowserNavigation::CALLBACKS[$client] ?? null;
        abort_unless($callback, 404);
        $challenge = $request->query('challenge');
        $state = $request->query('state');
        foreach ([$challenge, $state] as $value) {
            abort_unless(is_string($value) && preg_match('/^[a-f0-9]{64}$/D', $value), 400);
        }

        $code = $store->issue($client, $challenge, $store->rootHandle($request), (int) $request->user()->getAuthIdentifier());

        return BrowserNavigation::to($request, $callback.'?'.http_build_query(['code' => $code, 'state' => $state]));
    }
}
