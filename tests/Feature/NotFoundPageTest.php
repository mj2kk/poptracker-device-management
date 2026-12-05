<?php

namespace Tests\Feature;

use Illuminate\Foundation\Inspiring;
use Tests\TestCase;

final class NotFoundPageTest extends TestCase
{
    public function test_a_missing_page_shows_an_artisan_quote_and_links_to_its_own_sections(): void
    {
        $response = $this->get('/missing-page')
            ->assertNotFound()
            ->assertSeeText('Страница не найдена')
            ->assertSeeText('Вернуться назад')
            ->assertSeeText('Куда перейти')
            ->assertSee('href="/dashboard/phones#devices"', false)
            ->assertSee('href="/dashboard/phones#collection"', false)
            ->assertSee('href="/dashboard/phones#operations"', false);

        $html = $response->getContent();
        $containsArtisanQuote = Inspiring::quotes()->contains(function (string $quote) use ($html): bool {
            [$words, $author] = explode(' - ', $quote, 2);

            return str_contains($html, '<blockquote>'.e($words).'</blockquote>')
                && str_contains($html, '<figcaption>— '.e($author).'</figcaption>');
        });

        $this->assertTrue($containsArtisanQuote);
    }

    public function test_an_inertia_visit_opens_the_error_document_at_the_requested_url(): void
    {
        $this->withHeaders([
            'X-Inertia' => 'true',
            'X-Requested-With' => 'XMLHttpRequest',
            'Accept' => 'text/html, application/xhtml+xml',
        ])->get('/missing-page?view=details')
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', url('/missing-page?view=details'));
    }

    public function test_missing_api_and_json_requests_still_return_json_errors(): void
    {
        $this->get('/api/missing-page')->assertNotFound()->assertJsonStructure(['message']);
        $this->getJson('/missing-page')->assertNotFound()->assertJsonStructure(['message']);
    }
}
