<?php

namespace App\Http\Requests\Collection;

use App\Support\Farm\FarmAccess;
use Illuminate\Foundation\Http\FormRequest;

final class CollectionPageRequest extends FormRequest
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
            'page' => ['sometimes', 'integer', 'between:1,10000000'],
            'per_page' => ['sometimes', 'integer', 'in:10,20,50,100'],
            'anchor' => ['required_with:as_of', 'integer', 'min:0'],
            'as_of' => ['required_with:anchor', 'integer', 'min:1'],
        ];
    }
}
