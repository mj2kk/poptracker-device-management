<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

final class ApplicationRoutesTest extends TestCase
{
    public function test_credentials_open_the_requested_panel_and_logout_closes_it(): void
    {
        $this->withoutVite();
        Schema::create('users', function (Blueprint $table): void {
            $table->id();
            $table->string('username');
            $table->string('password');
            $table->rememberToken();
            $table->timestamps();
        });
        $user = User::create(['username' => 'operator', 'password' => Hash::make('fixture-password')]);
        $this->get('/dashboard/phones')->assertRedirect(route('login'));
        $this->get('/login')->assertOk();
        $this->post('/login', ['username' => 'operator', 'password' => 'fixture-password'])
            ->assertRedirect('/dashboard/phones');
        $this->assertAuthenticatedAs($user);
        $this->get('/')->assertRedirect('/dashboard/phones');
        $this->post('/logout')->assertRedirect(route('login'));
        $this->assertGuest();
    }

    public function test_other_applications_have_no_routes_on_this_site(): void
    {
        $this->get('/poptracker')->assertNotFound();
        $this->get('/data-room')->assertNotFound();
        $this->postJson('/poptracker')->assertNotFound();
    }
}
