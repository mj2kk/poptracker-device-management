import { Head, router } from '@inertiajs/react';
import {
    ChevronRight,
    ArrowUpLeft,
    CircleAlert,
    LogOut,
    RefreshCw,
    Smartphone,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DeviceWorkspace } from '@/features/farm/devices/DeviceWorkspace';
import { PendingEnrollmentDialog } from '@/features/farm/devices/EnrollmentCode';
import { api, base } from '@/features/farm/api/client';
import type { Device } from '@/features/farm/api/client';
import { DeviceCard } from '@/features/farm/devices/DeviceCard';
import { CollectionJournal } from '@/features/farm/collection/CollectionJournal';
import type { ProductionSnapshot } from '@/features/farm/jobs/Production';
import { Spark } from '@/components/Spark';
import './farm-dashboard.css';

export default function FarmDashboard({ canDevelop = false }: { canDevelop?: boolean }) {
    const [data, setData] = useState<ProductionSnapshot | null>(null);
    const [error, setError] = useState(''),
        [loading, setLoading] = useState(true);
    const [openedId, setOpenedId] = useState<string | null>(null);
    const url = base + '/production';
    const pending = useRef<AbortController | null>(null);
    const activeUrl = useRef<string | null>(null);
    // Секции появляются после загрузки Inertia, в том числе при прямом переходе со страницы 404.
    useEffect(() => {
        const section = window.location.hash.slice(1);
        if (['devices', 'collection', 'operations'].includes(section)) {
            document.getElementById(section)?.scrollIntoView();
        }
    }, []);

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
                    e instanceof Error && e.name !== 'AbortError'
                        ? e.message
                        : 'Farm не ответила вовремя.',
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
    const pendingEnrollments = canDevelop && live ? (data?.pending_enrollments ?? []) : [];
    const newPhones = pendingEnrollments.filter(
        (entry) => !devices.some((d) => d.device_id === entry.device_id),
    );
    const pendingCard = newPhones.find((entry) => entry.device_id === openedId);
    const openedEnrollment = pendingEnrollments.find((entry) => entry.device_id === openedId);
    const deviceSection = (
        <section id="devices" className="pf-devices">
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
                        device={d}
                        live={live}
                        open={() => setOpenedId(d.device_id)}
                        technical={canDevelop}
                    />
                ))}
            </section>
            {newPhones.map((entry) => (
                <button
                    type="button"
                    className="pf-enroll-pending"
                    key={entry.device_id}
                    onClick={() => setOpenedId(entry.device_id)}
                    aria-haspopup="dialog"
                >
                    <span>
                        <strong>{entry.display_name}</strong>
                        <small>Ожидает привязки</small>
                    </span>
                    <ChevronRight size={17} aria-hidden="true" />
                </button>
            ))}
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
            <Head title="Управление сбором · PopTracker Farm" />
            <header className="pf-top">
                <div className="pf-top-inner">
                    <nav aria-label="Навигация">
                        <a
                            href="https://hypefeed.7s-01d.online/poptracker"
                            className="pf-brand"
                            aria-label="PopTracker — коллекция ЮАР"
                        >
                            <Spark size={30} />
                            <span>
                                PopTracker<span>.</span>
                            </span>
                        </a>
                        <span className="pf-sep" aria-hidden="true">
                            /
                        </span>
                        <strong>Farm</strong>
                    </nav>
                    <div className="pf-tools">
                        <button
                            type="button"
                            className="pf-round-button"
                            aria-label="Выйти"
                            title="Выйти"
                            onClick={() => router.post('/logout')}
                        >
                            <LogOut size={19} />
                        </button>
                        <a
                            href="https://7s-01d.online/dashboard"
                            className="pf-round-button"
                            aria-label="Другие сервисы"
                            title="Другие сервисы"
                        >
                            <ArrowUpLeft size={19} />
                        </a>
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
                <div className="pf-heading">
                    <h1>
                        Управление сбором<span>.</span>
                    </h1>
                </div>
                {error && (
                    <div role="alert" className="pf-notice pf-error">
                        <CircleAlert size={17} />
                        {error}
                    </div>
                )}
                <CollectionJournal devices={devices}>{deviceSection}</CollectionJournal>
            </main>
            {pendingCard && (
                <PendingEnrollmentDialog
                    key={pendingCard.device_id}
                    entry={pendingCard}
                    close={() => setOpenedId(null)}
                />
            )}
            {devices
                .filter((d) => d.device_id === openedId)
                .map((d) => (
                    <DeviceWorkspace
                        key={d.device_id}
                        device={d}
                        onlineData={live}
                        canDevelop={canDevelop}
                        production={production}
                        enrollmentExpiresAt={openedEnrollment?.expires_at}
                        sampledAt={data!.sampled_at}
                        close={() => setOpenedId(null)}
                        refresh={refresh}
                    />
                ))}
        </div>
    );
}
