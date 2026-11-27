# PopTracker — Управление устройствами

Панель операторов PopTracker Farm открывается в Vuka DataRoom по маршруту `/dashboard/phones`. Оператор видит состояние устройств и очередь сбора. Пользователь с дополнительным правом разработчика может открыть технический режим и отправить задание устройству. [Открыть панель](https://7s-01d.online/dashboard/phones)

Нажмите на карточку телефона, чтобы назначить, изменить или удалить его SOCKS5-прокси. Эти действия доступны всем, кто уже имеет доступ к самой странице, в том числе в обычном режиме. Пароль остаётся на сервере. При конфликте изменений форма предлагает загрузить текущее назначение.

## Исходная версия

Первый коммит содержит 12 файлов каталога `dashboard/` из основной ветки Farm. Пути начинаются от корня Laravel-приложения. Совпадение этой версии с файлами на рабочем сервере на момент выделения проекта не проверено. [Исходный каталог в ревизии 7ebb1b0](https://github.com/mj2kk/poptracker-farm-agent/tree/7ebb1b0d1e89f684b5e03c31507bb1f9df03ac2e/dashboard)

## Состав и зависимости

| Файл | Назначение |
| --- | --- |
| `resources/js/pages/farm-dashboard.tsx` и соседние `farm-*` | Интерфейс React/Inertia, диалоги, стили и клиент HTTP. |
| `app/Http/Controllers/FarmDashboardController.php` | Проверка прав, валидация запросов и обмен JSON с Farm через PHP CLI. |
| `config/farm.php` | Списки операторов и разработчиков, которые задаёт окружение DataRoom. |
| `dataroom.patch` | Регистрация маршрутов в группе с авторизацией и ссылка в меню для операторов. |
| `tests/Feature/FarmDashboardTest.php` | Тесты доступа и параметров команд. |

Для работы нужны Laravel-приложение DataRoom с его авторизацией, React/Inertia, `lucide-react` и компонент `Spark` из `@/components/poptracker/Primitives`. Контроллер вызывает `/PopTracker Farm/server/bin/dashboard.php` от системного пользователя `popfarm`. Сервер Farm обслуживает очередь и обмен с устройствами. [Совместимая версия сервера Farm](https://github.com/mj2kk/poptracker-farm-agent/tree/6baa1ca5e2bf63db3ccd7ed6dfd7bd1b76bac2b2/server)

## Проверка в тестовой копии DataRoom

1. Перенесите каталоги `app/`, `config/`, `resources/` и `tests/` с сохранением путей.
2. Если базовая панель уже подключена, добавьте в ту же группу с авторизацией две декларации маршрутов `/dashboard/phones/devices/{device}/proxy` из патча. Для новой установки проверьте интеграцию командой `git apply --check /путь/к/dataroom.patch`. Если маршруты и ссылка в меню ещё отсутствуют, примените патч к совместимой версии DataRoom.
3. В корне тестового DataRoom выполните `php artisan route:list --path=dashboard/phones`, `php artisan test --filter=FarmDashboardTest` и `npm run build`.


Для выкладки карточки нужна миграция 013 и версия Farm с поддержкой действий `exit_show`, `exit_set` и `exit_clear` в `server/bin/dashboard.php`. Сначала обновите Farm, затем панель и её сборку. Для отката верните предыдущие маршруты, контроллер и клиентскую сборку панели, затем прежний обработчик Farm. Назначения хранятся в БД Farm.
