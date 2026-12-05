# PopTracker · Управление устройствами

Оператор открывает [панель телефонов](https://farm.7s-01d.online/dashboard/phones), выбирает устройство и запускает или приостанавливает сбор. Браузер обращается к Laravel-панели. Панель передаёт команду службе Farm на том же сервере. Телефон сам запрашивает работу по HTTPS и отправляет результат. Карточка устройства показывает отдельно состояние связи, экрана, прокси и последней операции.

## Где работает каждый компонент

| Компонент | В репозитории | На рабочем сервере |
| --- | --- | --- |
| Панель оператора, React, Laravel, вход, тесты | Корень репозитория | `/var/www/projects/farm-panel`, веб-корень `public/` |
| HTTP API устройств, привязка, прокси и журналы | [farm-service](farm-service/) содержит снимок 13 файлов службы и схем | `/PopTracker Farm/server`, входная точка `public/index.php` |
| Диспетчер заданий, хранение попыток и обработчики сбора | Внешняя зависимость панели | `/PopTracker Farm/server/bin/dashboard.php` и `/PopTracker Farm/server/tasks.php` |
| Агент Farm | Отдельное Android-приложение `cloud.poptracker.farm` | Выполняется на телефоне, обращается к `/api/device/v1/` |

Рабочая панель собирается из корня этого репозитория. Каталог `farm-service/` полезен для проверки поведения уже установленной службы. Для отдельного развёртывания службы требуются также её диспетчер, обработчики, полный набор миграций и серверная конфигурация.

## От клика до результата

1. **Открытие карточки.** Страница [farm-dashboard.tsx](resources/js/pages/farm-dashboard.tsx) получает снимок устройств и операций. [DeviceCard](resources/js/features/farm/devices/DeviceCard.tsx) рисует краткое состояние, [DeviceWorkspace](resources/js/features/farm/devices/DeviceWorkspace.tsx) открывает команды и историю выбранного телефона.
2. **Запуск.** Компонент кнопки передаёт намерение через [клиент панели](resources/js/features/farm/api/client.ts). Маршрут [routes/farm.php](routes/farm.php) направляет запуск производственного задания в [ProductionController::submit](app/Http/Controllers/Farm/ProductionController.php). Например, для обычного запуска «Сбор региона авторов» браузер передаёт вид сбора, устройство и идентификатор запроса. Список авторов подбирает служба Farm. При паузе или возобновлении панель передаёт идентификатор сессии и её ревизию. Это поведение проверяет [FarmDashboardTest](tests/Feature/FarmDashboardTest.php).
3. **Диспетчеризация.** [FarmGateway](app/Support/Farm/FarmGateway.php) проверяет права оператора и передаёт JSON через стандартный ввод локальному `bin/dashboard.php` от пользователя `popfarm`. Служба ведёт сессии сбора и создаёт задания для устройств. Ответ о запуске сессии ещё не подтверждает, что телефон взял задание.
4. **Выдача и результат.** Агент обращается к `tasks/claim`. [Входная точка](farm-service/public/index.php) и [dispatch](farm-service/farm.php) проверяют запрос и передают его диспетчеру. Служба фиксирует задание в `device_tasks`, а попытку исполнения — в `device_task_attempts`. Телефон передаёт результат отдельным запросом. Пустая выдача имеет HTTP-статус 204.
5. **Обновление интерфейса.** [SessionLog](resources/js/features/farm/sessions/SessionLog.tsx) подписывается на события выбранного устройства. [DeviceController](app/Http/Controllers/Farm/DeviceController.php) отдаёт поток событий, [device_sessions.php](farm-service/device_sessions.php) собирает данные сессии. Общий журнал всех устройств имеет отдельный [CollectionController](app/Http/Controllers/Farm/CollectionController.php).

## Где искать по симптому

| Что видно оператору | Какие файлы открыть и что проверить |
| --- | --- |
| Устройство зарегистрировано, но выглядит отключённым | [farm.php](farm-service/farm.php) содержит `enroll`, обработку heartbeat и расчёт статуса. Для действующего устройства статус online означает, что сервер видел heartbeat в последние 150 секунд. Состояние экрана имеет собственную метку времени. |
| Нужна повторная привязка телефона | [EnrollmentCode.tsx](resources/js/features/farm/devices/EnrollmentCode.tsx), [DeviceController.php](app/Http/Controllers/Farm/DeviceController.php), [enrollment_display.php](farm-service/enrollment_display.php). |
| Прокси назначен, но телефон сообщает другое состояние | [DeviceProxyController.php](app/Http/Controllers/Farm/DeviceProxyController.php) принимает изменения назначения. [exit_proxy.php](farm-service/exit_proxy.php) обрабатывает версию назначения и отчёт телефона. [proxy_inspection.php](farm-service/proxy_inspection.php) обслуживает проверку прокси. Отчёт Rethink приходит через heartbeat. |
| Кнопка запуска недоступна или вернула ошибку | [GeoPreview.tsx](resources/js/features/farm/jobs/GeoPreview.tsx) содержит `RunLaunch` и условия кнопок. [ProductionController.php](app/Http/Controllers/Farm/ProductionController.php) принимает команду. [FarmGateway.php](app/Support/Farm/FarmGateway.php) переводит ответы диспетчера в ошибки панели. |
| Запуск принят, но результата нет | Сначала посмотреть сессию в [SessionLog.tsx](resources/js/features/farm/sessions/SessionLog.tsx), затем время и исход запроса телефона в [claim_history.php](farm-service/claim_history.php). Состояние сессии, выдача задания и доставка результата — три отдельных события. |
| Есть результат, но его не видно в общей истории | [CollectionJournal.tsx](resources/js/features/farm/collection/CollectionJournal.tsx), [CollectionController.php](app/Http/Controllers/Farm/CollectionController.php), [collection_journal.php](farm-service/collection_journal.php) и [collection_chart.php](farm-service/collection_chart.php). |
| Панель не пускает после входа | [routes/web.php](routes/web.php) и [PanelSso](app/Support/PanelSso/) обслуживают вход. [FarmAccess.php](app/Support/Farm/FarmAccess.php) и [config/farm.php](config/farm.php) определяют права оператора и разработчика. |

## Локальная проверка

Нужны PHP 8.3 или новее в пределах версии, поддержанной Composer, SQLite для тестов, Composer и Node.js с npm. Версии зависимостей зафиксированы в lock-файлах. Для локального окружения используйте шаблон [.env.example](.env.example). Рабочие ключи, настройки входа и доступ к службе настраиваются отдельно от Git.

```sh
composer install
npm ci
npm run typecheck
npm run build
php vendor/bin/phpunit
php artisan route:list --path=dashboard/phones
```

5 декабря 2026 года сверены SHA-256 83 файлов развёрнутой панели и 13 файлов службы. Тесты, сборочные файлы, отсутствующие в рабочем релизе, и шаблон окружения взяты из рабочей копии панели. Общие модули SSO включены обычными файлами, поэтому checkout можно собрать отдельно от исследовательского репозитория. В тестах панели обращение к службе заменяется имитацией процесса.

## Входные ссылки из Studio Trending

Отдельная таблица `studio_trending_videos` хранит подтверждённые публичные пары автор/ролик. [Миграция](farm-service/database/040_studio_trending_videos_up.sql) копирует схему `production_feed_videos` в той же БД Farm. Поля идентификаторов проходят существующую проверку `feedId`. Источник и публичная ссылка сохраняются в JSON. Время наблюдения хранится в UTC. Первичный ключ по ролику защищает от дублей, конфликт владельцев отменяет весь импорт.

В установленной службе [CLI-импортер](farm-service/bin/import-studio-trending.php) получает JSON через стандартный ввод. [Проверка](farm-service/tests/studio_trending_videos.php) использует временную таблицу в отдельном соединении MySQL. Приём ссылок отделён от запуска сессий на телефонах.
