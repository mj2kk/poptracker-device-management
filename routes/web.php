<?php

use App\Http\Controllers\Auth\AuthenticatedSessionController;
use App\Support\PanelSso\PanelLogin;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;
use Inertia\Response;

if (config('panel-sso.enabled')) {
    Route::get('/login', [PanelLogin::class, 'start'])->middleware('guest')->name('login');
    Route::get('/sso/callback', [PanelLogin::class, 'callback'])->name('sso.callback');
} else {
    Route::middleware(['guest', 'cache.headers:no_store;private'])->group(function (): void {
        Route::get('/login', fn (): Response => Inertia::render('auth/login'))->name('login');
        Route::post('/login', [AuthenticatedSessionController::class, 'store'])
            ->middleware('throttle:20,1')
            ->name('login.store');
    });
}

Route::middleware(['auth', 'cache.headers:no_store;private'])->group(function (): void {
    Route::get('/', fn () => redirect('/dashboard/phones'));
    Route::get('/dashboard', fn () => redirect('/dashboard/phones'))->name('dashboard');
    $logout = config('panel-sso.enabled') ? [PanelLogin::class, 'logout'] : [AuthenticatedSessionController::class, 'destroy'];
    Route::post('/logout', $logout)->name('logout');
    require __DIR__.'/farm.php';
});
