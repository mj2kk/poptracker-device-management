<?php

namespace App\Support\Farm;

use Illuminate\Http\Request;

final class FarmAccess
{
    public static function allowed(Request $request): bool
    {
        $ids = array_filter(array_map('trim', explode(',', (string) config('farm.operator_ids'))));

        return $request->user() &&
            in_array((string) $request->user()->getAuthIdentifier(), $ids, true);
    }

    public static function canDevelop(Request $request): bool
    {
        $ids = array_map('trim', explode(',', (string) config('farm.developer_ids')));

        return self::allowed($request) &&
            in_array((string) $request->user()->getAuthIdentifier(), $ids, true);
    }
}
