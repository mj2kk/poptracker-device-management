import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { base } from '@/features/farm/api/client';
import type { Device } from '@/features/farm/api/client';
import './journal.css';

import { LiveActivity } from '@/features/farm/collection/charts/LiveActivity';
import { OperationHistory } from '@/features/farm/collection/charts/OperationHistory';
import {
    CollectionSelect,
    PhoneVolumes,
} from '@/features/farm/collection/charts/CollectionControls';
import { OperationTable } from '@/features/farm/collection/charts/OperationTable';
import {
    ChartPeriod,
    chartZone,
    initialRange,
    rangeLabel,
} from '@/features/farm/collection/charts/ChartPeriod';
import type { Activity } from '@/features/farm/collection/charts/LiveActivity';
import type { Bucket, Counts, Phone } from '@/features/farm/collection/charts/metrics';

type Snapshot = {
    totals: Counts;
    buckets: Bucket[];
    activity: Activity;
    phones: Phone[];
    head: string;
};
type FeedState = { query: string; data: Snapshot | null; state: 'connecting' | 'live' | 'retry' };
// Сервер посылает снимки по SSE. При смене фильтров старый поток нужно закрыть.
function useCollectionStream(query: string) {
    const [feed, setFeed] = useState<FeedState>({ query, data: null, state: 'connecting' });
    useEffect(() => {
        let stream: EventSource | null = null;
        let reconnect: number | undefined;
        let delayedStatus: number | undefined;
        function stop() {
            stream?.close();
            stream = null;
            window.clearTimeout(reconnect);
            window.clearTimeout(delayedStatus);
            delayedStatus = undefined;
        }
        function open() {
            stop();
            if (document.hidden) return;
            const source = new EventSource(base + '/collection/stream?' + query);
            stream = source;
            function update(state: FeedState['state'], data?: Snapshot) {
                if (stream !== source) return;
                setFeed((previous) => {
                    const snapshot = data ?? (previous.query === query ? previous.data : null);
                    return {
                        query,
                        data: snapshot,
                        state: state === 'live' && !snapshot ? 'connecting' : state,
                    };
                });
            }
            const connected = () => {
                window.clearTimeout(delayedStatus);
                delayedStatus = undefined;
                update('live');
            };
            source.onopen = connected;
            source.onerror = () => {
                if (stream !== source) return;
                if (delayedStatus === undefined)
                    delayedStatus = window.setTimeout(() => update('retry'), 4500);
                if (source.readyState === EventSource.CLOSED) {
                    update('retry');
                    reconnect = window.setTimeout(open, 3000);
                }
            };
            source.addEventListener('interrupted', () => update('retry'));
            source.addEventListener('collection', (event: MessageEvent<string>) => {
                if (stream !== source) return;
                try {
                    const snapshot = JSON.parse(event.data) as Snapshot;
                    window.clearTimeout(delayedStatus);
                    delayedStatus = undefined;
                    update('live', snapshot);
                } catch {
                    update('retry');
                    stop();
                    reconnect = window.setTimeout(open, 3000);
                }
            });
        }
        open();
        document.addEventListener('visibilitychange', open);
        return () => {
            stop();
            document.removeEventListener('visibilitychange', open);
        };
    }, [query]);
    return feed.query === query ? feed : { data: null, state: 'connecting' as const };
}

export function CollectionJournal({
    devices,
    children,
}: {
    devices: Device[];
    children: ReactNode;
}) {
    const [days, setDays] = useState(1);
    const [device, setDevice] = useState('all');
    const [pageSize, setPageSize] = useState(20);
    const [range, setRange] = useState(initialRange);
    const query = new URLSearchParams({
        days: String(days),
        period: range.period,
        zone: chartZone,
        step: range.step,
    });
    if (device !== 'all') query.set('device_id', device);
    if (range.period === 'custom') {
        query.set('from', range.from);
        query.set('to', range.to);
    }
    const { data, state } = useCollectionStream(query.toString());
    const setPhone = setDevice;
    const known = new Map((data?.phones ?? []).map((p) => [p.device_id ?? 'unassigned', p]));
    for (const phone of devices) {
        if (!known.has(phone.device_id))
            known.set(phone.device_id, {
                device_id: phone.device_id,
                display_name: phone.display_name,
                n: 0,
            });
    }
    const phones = [...known.values()].sort(
        (a, b) => b.n - a.n || (a.display_name ?? '').localeCompare(b.display_name ?? ''),
    );
    const phoneOptions = [
        { value: 'all', label: 'Все телефоны' },
        ...phones.map((p) => ({
            value: p.device_id ?? 'unassigned',
            label: p.display_name ?? p.device_id ?? 'Телефон не указан',
        })),
    ];
    if (!phoneOptions.some((p) => p.value === device))
        phoneOptions.push({
            value: device,
            label: device === 'unassigned' ? 'Телефон не указан' : device,
        });
    return (
        <>
            <section id="collection" className="pf-journal pf-live-card" aria-label="Статистика сбора">
                <div className="pf-journal-head">
                    <div className="pf-live-title">
                        <h2>Сбор в реальном времени</h2>
                        <span className="pf-stream-pill" data-state={state} role="status">
                            <i />
                            {state === 'live'
                                ? 'Поток подключён'
                                : state === 'retry'
                                  ? 'Связь прервана · переподключение'
                                  : 'Подключение…'}
                        </span>
                    </div>
                    <CollectionSelect
                        label="Телефон"
                        value={device}
                        options={phoneOptions}
                        onChange={setPhone}
                    />
                </div>
                <ChartPeriod range={range} onChange={setRange} />
                {data ? (
                    <LiveActivity
                        activity={data.activity}
                        label={rangeLabel(range)}
                        calendar={['today', '7d', '30d', 'month', 'custom'].includes(range.period)}
                    />
                ) : (
                    <div className="pf-live-loading">Ожидаем данные графика…</div>
                )}
            </section>
            {children}
            <div className="pf-history-filters">
                <CollectionSelect
                    label="Период истории"
                    value={String(days)}
                    options={[
                        { value: '1', label: '24 часа' },
                        { value: '7', label: '7 дней' },
                    ]}
                    onChange={(value) => setDays(Number(value))}
                />
            </div>
            <div className="pf-analysis-grid">
                {data && (
                    <OperationHistory
                        key={days + '/' + device}
                        buckets={data.buckets}
                        days={days}
                    />
                )}
                {data && <PhoneVolumes phones={phones} device={device} select={setPhone} />}
            </div>
            <section id="operations" className="pf-journal" aria-label="Журнал операций">
                <header className="pf-ledger-title">
                    <h2>Журнал операций</h2>
                    <span>{phoneOptions.find((p) => p.value === device)?.label}</span>
                </header>
                <OperationTable
                    key={days + '/' + device}
                    days={days}
                    device={device}
                    preferredSize={pageSize}
                    onSizeChange={setPageSize}
                    revision={
                        data
                            ? data.head +
                              '/' +
                              Object.values(data.totals).reduce((a, b) => a + b, 0)
                            : undefined
                    }
                />
            </section>
        </>
    );
}
