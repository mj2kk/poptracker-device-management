<?php

use App\Http\Controllers\Farm\CollectionController;
use App\Http\Controllers\Farm\DeviceController;
use App\Http\Controllers\Farm\DeviceProxyController;
use App\Http\Controllers\Farm\FarmDashboardController;
use App\Http\Controllers\Farm\ProductionController;
use Illuminate\Support\Facades\Route;

// Эта группа уже находится под middleware auth из web.php.
Route::prefix('dashboard/phones')
    ->name('farm.')
    ->group(function (): void {
        Route::get('/', [FarmDashboardController::class, 'index'])->name('index');
        Route::get('devices/{device}/sessions', [DeviceController::class, 'deviceSessions'])
            ->whereUuid('device')
            ->name('device.sessions');
        Route::post('devices/{device}/enrollment/reveal', [
            DeviceController::class,
            'revealEnrollment',
        ])
            ->whereUuid('device')
            ->middleware('throttle:30,1')
            ->name('device.enrollment.reveal');
        Route::get('devices/{device}/proxy', [DeviceProxyController::class, 'deviceProxy'])
            ->whereUuid('device')
            ->name('device.proxy');
        Route::match(['put', 'delete'], 'devices/{device}/proxy', [
            DeviceProxyController::class,
            'updateDeviceProxy',
        ])
            ->whereUuid('device')
            ->middleware('throttle:30,1')
            ->name('device.proxy.update');
        Route::post('devices/{device}/proxy/{operation}', [
            DeviceProxyController::class,
            'inspectDeviceProxy',
        ])
            ->whereUuid('device')
            ->whereIn('operation', ['reveal', 'check'])
            ->middleware('throttle:30,1')
            ->name('device.proxy.inspect');
        Route::get('collection/stream', [CollectionController::class, 'collectionStream'])->name(
            'collection.stream',
        );
        Route::get('collection/rows', [CollectionController::class, 'collectionPage'])->name(
            'collection.rows',
        );
        Route::get('production', [ProductionController::class, 'production'])->name('production');
        Route::post('production/jobs', [ProductionController::class, 'submit'])
            ->middleware('throttle:30,1')
            ->name('production.submit');
        Route::post('production/jobs/{id}/cancel', [ProductionController::class, 'cancel'])
            ->whereUuid('id')
            ->middleware('throttle:30,1')
            ->name('production.cancel');
        Route::post('production/evaluations', [ProductionController::class, 'evaluate'])
            ->middleware('throttle:10,1')
            ->name('production.evaluate');
        Route::post('production/queue', [ProductionController::class, 'queue'])
            ->middleware('throttle:30,1')
            ->name('production.queue');
        Route::get('snapshot', [FarmDashboardController::class, 'snapshot'])->name('snapshot');
        Route::post('tasks', [FarmDashboardController::class, 'store'])
            ->middleware('throttle:30,1')
            ->name('tasks');
    });
