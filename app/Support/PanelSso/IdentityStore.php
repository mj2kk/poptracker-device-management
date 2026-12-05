<?php

namespace App\Support\PanelSso;

use Illuminate\Cache\Repository;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

/** Общий реестр входов на одном сервере. Пароли, ключи Laravel и cookie остаются внутри каждого сайта. */
final class IdentityStore
{
    private Repository $cache;

    public function __construct()
    {
        $this->cache = Cache::build([
            'driver' => 'file',
            'path' => config('panel-sso.directory', '/var/lib/panel-sso'),
        ]);
    }

    public function rootHandle(Request $request): string
    {
        return hash_hmac('sha256', 'panel-login:'.$request->session()->getId(), config('app.key'));
    }

    /** Запрос на основном домене продлевает общий вход до окончания его периода бездействия. */
    public function registerRootActivity(string $handle, int $userId): bool
    {
        $key = 'session:'.$handle;
        $record = $this->cache->get($key);
        if ($record && $record['user'] === $userId && $record['updated'] > time() - 30) {
            return true;
        }

        return $this->cache->lock('lock:'.$key, 5)->block(3, function () use ($key, $userId): bool {
            $record = $this->cache->get($key);
            if ($record !== null && $record['user'] !== $userId) {
                return false;
            }

            return $this->cache->put($key, ['user' => $userId, 'updated' => time()], $this->lifetime());
        });
    }

    public function active(string $handle, int $userId): bool
    {
        $record = $this->cache->get('session:'.$handle);

        return $record !== null && $record['user'] === $userId;
    }

    public function revoke(string $handle): void
    {
        $key = 'session:'.$handle;
        $this->cache->lock('lock:'.$key, 5)->block(3, function () use ($key): void {
            // Отметка защищает от уже начавшегося запроса, который пытается продлить закрытый вход.
            $this->cache->put($key, ['user' => null, 'updated' => time()], $this->lifetime());
        });
    }

    public function issue(string $client, string $challenge, string $handle, int $userId): string
    {
        $code = bin2hex(random_bytes(32));
        $this->cache->put('code:'.hash('sha256', $code), [
            'client' => $client,
            'challenge' => $challenge,
            'handle' => $handle,
            'user' => $userId,
        ], 60);

        return $code;
    }

    public function redeem(string $client, string $code, string $verifier): ?array
    {
        $key = 'code:'.hash('sha256', $code);

        return $this->cache->lock('lock:'.$key, 5)->block(3, function () use ($key, $client, $verifier): ?array {
            $record = $this->cache->get($key);
            if (! $record || $client !== $record['client'] || ! hash_equals($record['challenge'], hash('sha256', $verifier))) {
                return null;
            }

            $this->cache->forget($key);
            if (! $this->active($record['handle'], $record['user'])) {
                return null;
            }

            return $record;
        });
    }

    private function lifetime(): int
    {
        return max(1, (int) config('session.lifetime', 120)) * 60;
    }
}
