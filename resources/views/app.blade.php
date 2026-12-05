<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <meta name="robots" content="noindex, nofollow">
    @viteReactRefresh
    @vite('resources/js/app.tsx')
    <x-inertia::head><title>Farm</title></x-inertia::head>
</head>
<body>
    <x-inertia::app />
</body>
</html>
