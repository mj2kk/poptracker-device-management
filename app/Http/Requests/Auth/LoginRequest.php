<?php

namespace App\Http\Requests\Auth;

use Illuminate\Auth\Events\Lockout;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class LoginRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'username' => ['required', 'string', 'max:80'],
            'password' => ['required', 'string', 'max:4096'],
            'remember' => ['sometimes', 'boolean'],
        ];
    }

    public function messages(): array
    {
        return [
            'username.required' => 'Введите логин.',
            'username.string' => 'Введите корректный логин.',
            'username.max' => 'Логин слишком длинный.',
            'password.required' => 'Введите пароль.',
            'password.string' => 'Введите корректный пароль.',
            'password.max' => 'Пароль слишком длинный.',
            'remember.boolean' => 'Некорректное значение поля «Запомнить меня».',
        ];
    }

    public function authenticate(): void
    {
        $key =
            'login:'.
            hash('sha256', Str::lower($this->string('username')->toString()).'|'.$this->ip());

        if (RateLimiter::tooManyAttempts($key, 5)) {
            event(new Lockout($this));
            $seconds = RateLimiter::availableIn($key);

            throw ValidationException::withMessages([
                'username' => "Слишком много попыток. Повторите через {$seconds} сек.",
            ]);
        }

        if (
            ! Auth::guard('web')->attempt(
                $this->safe()->only(['username', 'password']),
                $this->boolean('remember'),
            )
        ) {
            RateLimiter::hit($key, 60);

            throw ValidationException::withMessages([
                'username' => 'Неверный логин или пароль.',
            ]);
        }

        RateLimiter::clear($key);
    }
}
