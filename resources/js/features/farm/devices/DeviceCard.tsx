import { BatteryMedium, ChevronRight, Monitor } from 'lucide-react';
import { shortTime, type Device } from '@/features/farm/api/client';
import { commandLabels } from '@/features/farm/jobs/Production';

const types: Record<string, string> = {
    PING: 'Проверка связи',
    GET_DEVICE_STATUS: 'Статус устройства',
    EXECUTE_TEST_TASK: 'Тест выполнения',
    COLLECT_TEST_DATA: 'Сбор тестовых данных',
    UI_TEST_SCENARIO: 'Тест интерфейса Farm',
};
function taskName(type: string) {
    if (type === 'FRESH_AUTHOR_GEO_V1') return 'Проверка региона авторов';
    return type === 'ARCHIVE_COMMENTS_V1' ? commandLabels.COLLECT_COMMENTS : (types[type] ?? type);
}
const deviceErrors: Record<string, string> = {
    ACCESSIBILITY_DISABLED: 'Отключена служба теста',
    TARGET_PACKAGE_MISMATCH: 'Открыто другое приложение',
    TEST_SCREEN_NOT_OPEN: 'Тестовый экран закрыт',
    SCENARIO_TIMEOUT: 'Время теста истекло',
    STEP_TIMEOUT: 'Время шага истекло',
    LEASE_EXPIRED: 'Устройство не подтвердило результат вовремя',
    INVALID_PAYLOAD: 'Некорректные параметры задания',
    EXECUTION_UNKNOWN: 'Результат не подтверждён',
    UNSUPPORTED_TASK: 'Агент не поддерживает задание',
    NODE_NOT_FOUND: 'Элемент тестового экрана не найден',
};
const connection: Record<string, string> = {
    online: 'Онлайн',
    offline: 'Офлайн',
    registered: 'Зарегистрирован',
    revoked: 'Доступ отозван',
};
// После потери связи последнее значение screen_on уже не описывает текущий экран.
function describeScreen(device: Device, fresh: boolean): string {
    if (!fresh) return 'Нет свежих данных';
    if (device.status !== 'online') return 'Экран недоступен';
    if (device.screen_on === null) return 'Состояние экрана неизвестно';
    return device.screen_on ? 'Экран включён' : 'Экран выключен';
}

export function DeviceCard({
    device,
    live,
    technical,
    open,
}: {
    device: Device;
    live: boolean;
    technical: boolean;
    open: () => void;
}) {
    const online = live && device.status === 'online';
    const lit = online && device.screen_on === true;
    const display = describeScreen(device, live);
    let taskLabel: string | null = null;
    if (device.current_task) {
        const taskType = device.current_task.type;
        taskLabel =
            technical || taskType === 'ARCHIVE_COMMENTS_V1'
                ? taskName(taskType)
                : 'Служебное задание';
    }

    let agentStatus = '—';
    if (live && online) {
        agentStatus = taskLabel ? 'Занят' : 'Свободен';
    } else if (live) {
        agentStatus = 'Недоступен';
    }
    const maker = (device.manufacturer ?? device.display_name.split(' ')[0]).toLowerCase();
    const tone = maker.includes('xiaomi')
        ? 'apricot'
        : maker.includes('oneplus')
          ? 'blue'
          : 'green';
    return (
        <article className="pf-card" data-tone={tone} data-device={device.device_id}>
            <div className="pf-stage">
                <span className={'pf-status ' + (online ? 'is-online' : '')}>
                    <i />
                    {live ? (connection[device.status] ?? device.status) : 'Нет данных'}
                </span>
                <span className="pf-battery">
                    <BatteryMedium size={17} />
                    {device.battery_percent === null ? '—' : device.battery_percent + '%'}
                </span>
                <div className={'pf-phone ' + (lit ? 'is-lit' : '')} aria-hidden="true">
                    <span className="pf-glass">
                        <i className="pf-wall" />
                        <i className="pf-lens" />
                        {lit && <span className="pf-gesture" />}
                    </span>
                </div>
            </div>
            <div className="pf-card-body">
                <h2>
                    <button
                        type="button"
                        className="pf-device-open"
                        aria-haspopup="dialog"
                        aria-label={'Открыть карточку ' + device.display_name}
                        onClick={open}
                    >
                        {device.display_name}
                        <ChevronRight size={17} aria-hidden="true" />
                    </button>
                </h2>
                <p className="pf-spec">
                    Android {device.android_version}
                    <b>·</b>Farm {device.agent_version}
                </p>
                <div className={'pf-screen-state ' + (lit ? 'lit-text' : '')}>
                    <Monitor size={15} />
                    {display}
                </div>
                <dl className="pf-details">
                    <div>
                        <dt>Последняя связь</dt>
                        <dd>{shortTime(device.last_seen_at, true)}</dd>
                    </div>
                    <div>
                        <dt>Задание</dt>
                        <dd>{live ? (taskLabel ?? '—') : '—'}</dd>
                    </div>
                    <>
                        <div>
                            <dt>Агент Farm</dt>
                            <dd>{agentStatus}</dd>
                        </div>
                        <div>
                            <dt>Последняя ошибка</dt>
                            <dd>
                                {device.last_error
                                    ? (deviceErrors[device.last_error.code] ??
                                          'Ошибка выполнения') +
                                      ' · ' +
                                      shortTime(device.last_error.at, true)
                                    : '—'}
                            </dd>
                        </div>
                    </>
                </dl>
            </div>
        </article>
    );
}
