import { Head, Link } from '@inertiajs/react';
import {
    BatteryMedium,
    ChevronRight,
    ArrowUpLeft,
    CircleAlert,
    Monitor,
    RefreshCw,
    Smartphone,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DeviceWorkspace } from './farm-device-workspace';
import { PendingEnrollmentDialog } from './farm-enrollment-code';
import { api, base, shortTime } from './farm-api';
import type { Device } from './farm-api';
import { commandLabels } from './farm-production';
import { CollectionJournal } from '@/components/FarmCollectionJournal';
import type { ProductionSnapshot } from './farm-production';
import { Spark } from '@/components/poptracker/Primitives';
import './farm-dashboard.css';

const types: Record<string, string> = {
    PING: 'Проверка связи',
    GET_DEVICE_STATUS: 'Статус устройства',
    EXECUTE_TEST_TASK: 'Тест выполнения',
    COLLECT_TEST_DATA: 'Сбор тестовых данных',
    UI_TEST_SCENARIO: 'Тест интерфейса Farm',
};
function taskName(type: string) {
    if (type === 'FRESH_AUTHOR_GEO_V1') return 'Проверка региона авторов';
    return type === 'ARCHIVE_COMMENTS_V1' ? commandLabels.COLLECT_COMMENTS : types[type] ?? type;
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
function DeviceCard({
    d,
    live,
    technical,
    open,
}: {
    d: Device;
    live: boolean;
    technical: boolean;
    open: () => void;
}) {
    const online = live && d.status === 'online';
    const lit = online && d.screen_on === true;
    const display = !live
        ? 'Нет свежих данных'
        : !online
          ? 'Экран недоступен'
          : d.screen_on === null
            ? 'Состояние экрана неизвестно'
            : lit
              ? 'Экран включён'
              : 'Экран выключен';
    const taskLabel = d.current_task
        ? technical || d.current_task.type === 'ARCHIVE_COMMENTS_V1'
            ? taskName(d.current_task.type)
            : 'Служебное задание'
        : null;
    const maker = (d.manufacturer ?? d.display_name.split(' ')[0]).toLowerCase();
    const tone = maker.includes('xiaomi') ? 'apricot' : maker.includes('oneplus') ? 'blue' : 'green';
    return (
        <article className="pf-card" data-tone={tone} data-device={d.device_id}>
            <div className="pf-stage">
                <span className={'pf-status ' + (online ? 'is-online' : '')}>
                    <i />
                    {live ? (connection[d.status] ?? d.status) : 'Нет данных'}
                </span>
                <span className="pf-battery">
                    <BatteryMedium size={17} />
                    {d.battery_percent === null ? '—' : d.battery_percent + '%'}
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
                <h2><button type="button" className="pf-device-open" aria-haspopup="dialog"
                    aria-label={'Открыть карточку ' + d.display_name} onClick={open}>
                    {d.display_name}<ChevronRight size={17} aria-hidden="true" />
                </button></h2>
                <p className="pf-spec">
                    Android {d.android_version}
                    <b>·</b>Farm {d.agent_version}
                </p>
                <div className={'pf-screen-state ' + (lit ? 'lit-text' : '')}>
                    <Monitor size={15} />
                    {display}
                </div>
                <dl className="pf-details">
                    <div>
                        <dt>Последняя связь</dt>
                        <dd>{shortTime(d.last_seen_at, true)}</dd>
                    </div>
                    <div>
                        <dt>Задание</dt>
                        <dd>{live ? (taskLabel ?? '—') : '—'}</dd>
                    </div>
                    <>
                            <div>
                                <dt>Агент Farm</dt>
                                <dd>
                                    {!live
                                        ? '—'
                                        : !online
                                          ? 'Недоступен'
                                          : taskLabel
                                            ? 'Занят'
                                            : 'Свободен'}
                                </dd>
                            </div>
                            <div>
                                <dt>Последняя ошибка</dt>
                                <dd>
                                    {d.last_error
                                        ? (deviceErrors[d.last_error.code] ?? 'Ошибка выполнения') +
                                          ' · ' +
                                          shortTime(d.last_error.at, true)
                                        : '—'}
                                </dd>
                            </div>
                    </>
                </dl>
            </div>
        </article>
    );
}

export default function FarmDashboard({ canDevelop = false }: { canDevelop?: boolean }) {
    const [data, setData] = useState<ProductionSnapshot | null>(null);
    const [error, setError] = useState(''),
        [loading, setLoading] = useState(true);
    const [openedId, setOpenedId] = useState<string | null>(null);
    const url = base + '/production';
    const pending = useRef<AbortController | null>(null);
    const activeUrl = useRef<string | null>(null);
    const refresh = useCallback(async () => {
        if (activeUrl.current !== url || pending.current) return;
        const c = new AbortController();
        pending.current = c;
        setLoading(true);
        const timer = window.setTimeout(() => c.abort(), 17000);
        try {
            const next = await api<ProductionSnapshot>(url, { signal: c.signal });
            if (pending.current === c) {
                setData(next);
                setError('');
            }
        } catch (e) {
            if (pending.current === c)
                setError(
                    e instanceof Error && e.name !== 'AbortError' ? e.message : 'Farm не ответила вовремя.',
                );
        } finally {
            clearTimeout(timer);
            if (pending.current === c) {
                pending.current = null;
                setLoading(false);
            }
        }
    }, [url]);
    useEffect(() => {
        activeUrl.current = url;
        void refresh();
        const tick = () => {
            if (!document.hidden) void refresh();
        };
        const id = window.setInterval(tick, 5000);
        document.addEventListener('visibilitychange', tick);
        return () => {
            activeUrl.current = null;
            clearInterval(id);
            document.removeEventListener('visibilitychange', tick);
            const c = pending.current;
            pending.current = null;
            c?.abort();
        };
    }, [refresh, url]);
    const production = data;
    const devices = data?.devices ?? [],
        live = !!data && !error;
    const online = devices.filter((d) => d.status === 'online').length,
        lit = devices.filter((d) => d.status === 'online' && d.screen_on === true).length;
    const pendingEnrollments=canDevelop && live ? data?.pending_enrollments??[] : [];
    const newPhones=pendingEnrollments.filter(entry=>!devices.some(d=>d.device_id===entry.device_id));
    const pendingCard=newPhones.find(entry=>entry.device_id===openedId);
    const openedEnrollment=pendingEnrollments.find(entry=>entry.device_id===openedId);
    const deviceSection = (
        <section className="pf-devices">
            <div className="pf-section-head">
                <h2>
                    <Smartphone size={18} />
                    Устройства <span>{data ? devices.length : '—'}</span>
                </h2>
                <div className="pf-summary">
                    {live ? (
                        <>
                            <i />
                            {online} онлайн <b>·</b> Экран включён у {lit}
                        </>
                    ) : error ? (
                        'Обновление приостановлено'
                    ) : (
                        'Получаем состояние…'
                    )}
                </div>
            </div>
            <section className="pf-grid" aria-label="Устройства">
                {devices.map((d) => (
                    <DeviceCard
                        key={d.device_id}
                        d={d}
                        live={live}
                        open={() => setOpenedId(d.device_id)}
                        technical={canDevelop}
                    />
                ))}
            </section>
            {newPhones.map(entry=><button type="button" className="pf-enroll-pending" key={entry.device_id}
                onClick={()=>setOpenedId(entry.device_id)} aria-haspopup="dialog"><span><strong>{entry.display_name}</strong>
                <small>Ожидает привязки</small></span><ChevronRight size={17} aria-hidden="true"/></button>)}
            {!devices.length && !pendingEnrollments.length && (
                <p className="pf-empty">
                    {data
                        ? 'Зарегистрированных устройств пока нет.'
                        : error
                          ? 'Данные устройств недоступны.'
                          : 'Загружаем устройства…'}
                </p>
            )}
        </section>
    );
    return (
        <div className="pf-page">
            <Head
                title="Управление сбором · PopTracker Farm"
            />
            <header className="pf-top">
                <div className="pf-top-inner">
                    <nav aria-label="Навигация">
                        <Link href="/poptracker" className="pf-brand" aria-label="PopTracker — коллекция ЮАР">
                            <Spark size={30} /><span>PopTracker<span>.</span></span>
                        </Link>
                        <span className="pf-sep" aria-hidden="true">/</span>
                        <strong>Farm</strong>
                    </nav>
                    <div className="pf-tools">
                        <Link href="/dashboard" className="pf-round-button" aria-label="Другие сервисы" title="Другие сервисы"><ArrowUpLeft size={19} /></Link>
                    <button
                        type="button"
                        onClick={() => void refresh()}
                        disabled={loading}
                        aria-label="Обновить данные"
                        className="pf-refresh"
                    >
                        <RefreshCw size={15} className={loading ? 'pf-spin' : ''} />
                        <span>Обновить</span>
                    </button>
                    </div>
                </div>
            </header>
            <main className="pf-main">
                <div className="pf-heading"><h1>Управление сбором<span>.</span></h1></div>
                {error && (
                    <div role="alert" className="pf-notice pf-error">
                        <CircleAlert size={17} />
                        {error}
                    </div>
                )}
                <CollectionJournal devices={devices}>{deviceSection}</CollectionJournal>
            </main>
            {pendingCard && <PendingEnrollmentDialog key={pendingCard.device_id} entry={pendingCard} close={()=>setOpenedId(null)}/>}
            {devices.filter(d => d.device_id === openedId).map(d => <DeviceWorkspace key={d.device_id}
                device={d} onlineData={live} canDevelop={canDevelop} production={production} enrollmentExpiresAt={openedEnrollment?.expires_at} sampledAt={data!.sampled_at}
                close={() => setOpenedId(null)} refresh={refresh} />)}
        </div>
    );
}
