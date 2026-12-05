<?php

namespace App\Http\Requests\Collection;

use App\Support\Farm\FarmAccess;
use Illuminate\Foundation\Http\FormRequest;

final class CollectionStreamRequest extends FormRequest
{
    public function authorize(): bool
    {
        return FarmAccess::allowed($this);
    }

    public function rules(): array
    {
        return [
            'days' => ['sometimes', 'integer', 'in:1,7'],
            'device_id' => [
                'sometimes',
                $this->query('device_id') === 'unassigned' ? 'in:unassigned' : 'uuid',
            ],
            'period' => ['sometimes', 'in:5m,15m,1h,today,7d,30d,month,custom'],
            'zone' => ['required_with:period', 'timezone'],
            'step' => ['sometimes', 'integer', 'in:0,300,900,3600,14400,86400'],
            'from' => [
                'required_if:period,custom',
                'date_format:Y-m-d',
                'after_or_equal:1970-01-01',
            ],
            'to' => ['required_if:period,custom', 'date_format:Y-m-d', 'after_or_equal:from'],
            'before' => ['sometimes', 'integer', 'min:1'],
        ];
    }
}
