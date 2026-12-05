<?php

use App\Http\Middleware\HandleInertiaRequests;
use App\Support\PanelSso\PanelSession;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->web(append: [PanelSession::class, HandleInertiaRequests::class]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // При переходе через Inertia открываем полноценную страницу ошибки по тому же адресу.
        $exceptions->render(function (NotFoundHttpException $exception, Request $request) {
            $isPageVisit = $request->isMethod('GET') && $request->header('X-Inertia');
            $wantsJson = $request->is('api/*') || $request->expectsJson();

            if ($isPageVisit && ! $wantsJson) {
                return Inertia::location($request->fullUrl());
            }

            return null;
        });

        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
