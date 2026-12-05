@php
    use Illuminate\Foundation\Inspiring;

    // Artisan добавляет терминальную разметку при выводе. Для HTML берём исходный текст и автора.
    [$quotation, $author] = explode(' - ', Inspiring::quotes()->random(), 2);
    $home = route('farm.index', absolute: false);
    $sections = [
        ['label' => 'Устройства', 'url' => route('farm.index', absolute: false).'#devices'],
        ['label' => 'Статистика сбора', 'url' => route('farm.index', absolute: false).'#collection'],
        ['label' => 'Журнал операций', 'url' => route('farm.index', absolute: false).'#operations'],
    ];
@endphp
<!doctype html>
<html lang="ru" class="not-found-page">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <meta name="color-scheme" content="dark">
    <title>404 · Страница не найдена · Farm</title>
    <link rel="stylesheet" href="{{ asset('not-found/page.css') }}">
    <script defer src="{{ asset('not-found/page.js') }}"></script>
</head>
<body>
    <header class="masthead">
        <a class="brand" href="{{ $home }}">
            <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
            Farm
        </a>
        <a class="home-link" href="{{ $home }}">На главную <span aria-hidden="true">↗</span></a>
    </header>

    <main>
        <section class="scene" aria-labelledby="error-title">
            <canvas class="letter-field" aria-hidden="true"></canvas>
            <div class="scene-inner">
                <h1 id="error-title">
                    <span class="error-code">404</span>
                    <span class="error-title">Страница не найдена</span>
                </h1>
                <a class="back-button" data-go-back href="{{ $home }}">
                    <span aria-hidden="true">←</span> Вернуться назад
                </a>
            </div>
            <button type="button" class="motion-toggle" data-motion-toggle hidden aria-pressed="false" aria-label="Приостановить анимацию фона">
                <span aria-hidden="true"></span>
            </button>
        </section>

        <div class="recovery">
            <figure class="inspiration" lang="en">
                <span class="quote-mark" aria-hidden="true">“</span>
                <div>
                    <blockquote>{{ $quotation }}</blockquote>
                    <figcaption>— {{ $author }}</figcaption>
                </div>
            </figure>
            <nav class="sections" aria-labelledby="section-title">
                <h2 id="section-title">Куда перейти</h2>
                <ul>
                    @foreach ($sections as $section)
                        <li><a href="{{ $section['url'] }}">{{ $section['label'] }} <span aria-hidden="true">↗</span></a></li>
                    @endforeach
                </ul>
            </nav>
        </div>
    </main>
</body>
</html>
