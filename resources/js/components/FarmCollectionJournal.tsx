import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { base } from '../pages/farm-api';
import type { Device } from '../pages/farm-api';
import './farm-collection-journal.css';

import { LiveActivity } from './farm-charts/LiveActivity';
import { OperationHistory } from './farm-charts/OperationHistory';
import { CollectionSelect, PhoneVolumes } from './farm-charts/CollectionControls';
import { metrics, stamp } from './farm-charts/metrics';
import type { Bucket, Counts, Minute, Outcome, Phone } from './farm-charts/metrics';

const operations: Record<string, string> = {
    FRESH_AUTHOR_GEO_V1: 'Проверка региона авторов', ARCHIVE_COMMENTS_V1: 'Проверка архива комментариев',
    PUBLICATION_LINK_V1: 'Поиск ссылки на публикацию', AUTHOR_PUBLICATIONS_V1: 'Страница публикаций автора',
    AUTHOR_PUBLICATIONS_PROBE_V1: 'Поиск публикаций автора', WEEK_VIDEO_OBSERVATION_V1: 'Наблюдение за видео',
    STUDIO_SEARCH: 'Поисковый запрос TikTok Studio',
};
const details: Record<string, string> = {
    query: 'Поисковый запрос', period: 'Период данных', evidence: 'Источник записи', snapshot_key: 'ID снимка Studio', username: 'Имя автора',
    result: 'Ответ источника', error: 'Код ошибки', author_id: 'ID автора', video_id: 'ID видео',
    kind: 'Тип наблюдения', video_ids: 'ID найденных видео', authors: 'ID проверенных авторов',
    videos: 'Видео в ответе', comments: 'Комментарии в ответе', observations: 'Наблюдения', run_id: 'ID запуска',
};
type Entry = {
    id: string; event_id: string; device_id: string | null; display_name: string | null;
    started_at: string | null; finished_at: string; task_id: string | null; job_id: string | null;
    operation: string; outcome: Outcome; details: Record<string, string | number | string[]>;
};
type Snapshot = { totals: Counts; buckets: Bucket[]; minutes: Minute[]; phones: Phone[]; rows: Entry[]; more: boolean };
type FeedState = { query: string; data: Snapshot | null; state: 'connecting' | 'live' | 'retry' };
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
                setFeed(previous => {
                    const snapshot = data ?? (previous.query === query ? previous.data : null);
                    return { query, data: snapshot, state: state === 'live' && !snapshot ? 'connecting' : state };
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
                if (delayedStatus === undefined) delayedStatus = window.setTimeout(() => update('retry'), 4500);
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
        return () => { stop(); document.removeEventListener('visibilitychange', open); };
    }, [query]);
    return feed.query === query ? feed : { data: null, state: 'connecting' as const };
}

export function CollectionJournal({ devices, children }: { devices: Device[]; children: ReactNode }) {
    const [days, setDays] = useState(1);
    const [device, setDevice] = useState('all');
    const [pages, setPages] = useState<string[]>(['']);
    const before = pages[pages.length-1];
    const query = new URLSearchParams({ days: String(days) });
    if (device !== 'all') query.set('device_id', device);
    if (before) query.set('before', before);
    const { data, state } = useCollectionStream(query.toString());
    const setPhone = (id: string) => { setDevice(id); setPages(['']); };
    const known = new Map((data?.phones ?? []).map(p=>[p.device_id ?? 'unassigned',p]));
    for (const phone of devices) {
        if (!known.has(phone.device_id)) known.set(phone.device_id,{device_id:phone.device_id,display_name:phone.display_name,n:0});
    }
    const phones = [...known.values()].sort((a,b)=>b.n-a.n || (a.display_name ?? '').localeCompare(b.display_name ?? ''));
    const phoneOptions = [{value:'all',label:'Все телефоны'}, ...phones.map(p=>({value:p.device_id ?? 'unassigned',label:p.display_name ?? p.device_id ?? 'Телефон не указан'}))];
    if (!phoneOptions.some(p=>p.value===device)) phoneOptions.push({value:device,label:device==='unassigned'?'Телефон не указан':device});
    return <>
        <section className="pf-journal pf-live-card" aria-label="Статистика сбора">
            <div className="pf-journal-head"><div className="pf-live-title"><h2>Сбор в реальном времени</h2>
                <span className="pf-stream-pill" data-state={state} role="status"><i/>{state === 'live' ? 'Поток подключён'
                    : state === 'retry' ? 'Связь прервана · переподключение' : 'Подключение…'}</span></div>
                <CollectionSelect label="Телефон" value={device} options={phoneOptions} onChange={setPhone}/>
            </div>
            {data ? <LiveActivity minutes={data.minutes}/> : <div className="pf-live-loading">Ожидаем данные графика…</div>}
        </section>
        {children}
        <div className="pf-history-filters"><CollectionSelect label="Период истории" value={String(days)}
            options={[{value:'1',label:'24 часа'},{value:'7',label:'7 дней'}]}
            onChange={value=>{setDays(Number(value));setPages(['']);}}/></div>
        <div className="pf-analysis-grid">
            {data && <OperationHistory key={days+'/'+device} buckets={data.buckets} days={days}/>}
            {data && <PhoneVolumes phones={phones} device={device} select={setPhone}/>}
        </div>
        <section className="pf-journal" aria-label="Журнал операций">
            <header className="pf-ledger-title"><h2>Журнал операций</h2><span>{phoneOptions.find(p=>p.value===device)?.label}</span></header>
            {data && <>
                {data.rows.length > 0 ? <div className="pf-journal-scroll"><table>
                    <thead><tr><th>Время, UTC</th><th>Телефон</th><th>Операция и данные</th><th>Результат</th></tr></thead>
                    <tbody>{data.rows.map(row => <tr key={row.id}>
                        <td>{stamp(row.finished_at)}</td>
                        <td title={row.device_id ?? undefined}>{row.display_name ?? row.device_id ?? 'Телефон не указан'}</td>
                        <td><details><summary>{operations[row.operation] ?? row.operation}</summary><dl>
                            {row.started_at && <><dt>Начало, UTC</dt><dd>{stamp(row.started_at)}</dd></>}
                            <dt>ID события</dt><dd>{row.event_id}</dd>
                            {row.task_id && <><dt>ID задания</dt><dd>{row.task_id}</dd></>}
                            {row.job_id && <><dt>ID запуска задания</dt><dd>{row.job_id}</dd></>}
                            {Object.entries(row.details).map(([key, value]) => <div key={key}>
                                <dt>{details[key] ?? key}</dt><dd>{Array.isArray(value) ? value.join(', ') : value}</dd>
                            </div>)}
                        </dl></details></td>
                        <td><span className="pf-journal-outcome"><i data-outcome={row.outcome} style={{background:metrics[row.outcome].color}} />{metrics[row.outcome].label}</span></td>
                    </tr>)}</tbody>
                </table></div> : <p className="pf-empty">За этот период операций {pages.length > 1 ? 'на этой странице ' : ''}нет.</p>}
                {(data.more || pages.length > 1) && <nav aria-label="Страницы журнала" className="pf-journal-paging">
                    {pages.length > 1 && <button className="pf-btn" onClick={() => setPages(p => p.slice(0,-1))}>Новее</button>}
                    {data.more && <button className="pf-btn" onClick={() => setPages(p => [...p,data.rows[data.rows.length-1].id])}>Старее</button>}
                </nav>}
            </>}
        </section>
    </>;
}
