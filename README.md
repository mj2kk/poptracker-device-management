# PopTracker — Управление устройствами

Панель операторов PopTracker Farm открывается в Vuka DataRoom по маршруту `/dashboard/phones`. Оператор видит состояние устройств и очередь сбора. Пользователь с дополнительным правом разработчика может открыть технический режим и отправить задание устройству. [Открыть панель](https://7s-01d.online/dashboard/phones)

## Исходная версия

Первый коммит содержит 12 файлов каталога `dashboard/` из основной ветки Farm. Пути начинаются от корня Laravel-приложения. Совпадение этой версии с файлами на рабочем сервере на момент выделения проекта не проверено. [Исходный каталог в ревизии 7ebb1b0](https://github.com/mj2kk/poptracker-farm-agent/tree/7ebb1b0d1e89f684b5e03c31507bb1f9df03ac2e/dashboard)

## Состав и зависимости

| Файл | Назначение |
| --- | --- |
| `resources/js/pages/farm-dashboard.tsx` и соседние `farm-*` | Интерфейс React/Inertia, диалоги, стили и клиент HTTP. |
| `app/Http/Controllers/FarmDashboardController.php` | Проверка прав, валидация запросов и обмен JSON с Farm через PHP CLI. |
| `config/farm.php` | Списки операторов и разработчиков, которые задаёт окружение DataRoom. |
| `dataroom.patch` | Регистрация восьми маршрутов в группе с авторизацией и ссылка в меню для операторов. |
| `tests/Feature/FarmDashboardTest.php` | Тесты доступа и параметров команд. |

Для работы нужны Laravel-приложение DataRoom с его авторизацией, React/Inertia, `lucide-react` и компонент `Spark` из `@/components/poptracker/Primitives`. Контроллер вызывает `/PopTracker Farm/server/bin/dashboard.php` от системного пользователя `popfarm`. Сервер Farm обслуживает очередь и обмен с устройствами. [Совместимая версия сервера Farm](https://github.com/mj2kk/poptracker-farm-agent/tree/7ebb1b0d1e89f684b5e03c31507bb1f9df03ac2e/server)

## Проверка в тестовой копии DataRoom

1. Перенесите каталоги `app/`, `config/`, `resources/` и `tests/` с сохранением путей.
2. Проверьте интеграцию командой `git apply --check /путь/к/dataroom.patch`. Если маршруты и ссылка в меню ещё отсутствуют, примените патч к совместимой версии DataRoom.
3. В корне тестового DataRoom выполните `php artisan route:list --path=dashboard/phones`, `php artisan test --filter=FarmDashboardTest` и `npm run build`.
