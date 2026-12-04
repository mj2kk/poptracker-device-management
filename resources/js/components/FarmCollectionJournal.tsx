import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { base } from '../pages/farm-api';
import type { Device } from '../pages/farm-api';
import './farm-collection-journal.css';

const outcomes = {
    ok: 'Выполнено', partial: 'Частично', empty: 'Без результата',
    duplicate: 'Повтор', error: 'Ошибка', expired: 'Истёк срок',
};
type Outcome = keyof typeof outcomes;
type Counts = Record<Outcome, number>;
const statuses = Object.keys(outcomes) as Outcome[];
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
type Snapshot = { totals: Counts; buckets: { time: string; counts: Counts }[]; phones: { device_id: string | null; display_name: string | null; n: number }[]; rows: Entry[]; more: boolean };
const utc = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
function stamp(value: string) { return utc.format(new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z')); }
function total(counts: Counts) { return Object.values(counts).reduce((sum, n) => sum + n, 0); }

function Timeline({ buckets, days }: { buckets: Snapshot['buckets']; days: number }) {
    const [selected, setSelected] = useState<string | null>(null);
    const current = buckets.find(bucket => bucket.time === selected);
    const max = Math.max(1, ...buckets.map(bucket => total(bucket.counts)));
    return <figure className="pf-journal-chart">
        <figcaption>Операции {days === 1 ? 'по часам' : 'за каждые 6 часов'} <small>UTC</small></figcaption>
        <div className="pf-chart-plot" role="group" aria-label="Количество операций за интервал">
            {buckets.map(bucket => {
                const description = stamp(bucket.time) + ' UTC · ' + total(bucket.counts) + ' операций';
                return <button type="button" className="pf-chart-bin" key={bucket.time} title={description}
                    aria-pressed={selected === bucket.time} aria-label={description}
                    onClick={() => setSelected(selected === bucket.time ? null : bucket.time)}>
                    {statuses.map(status => bucket.counts[status] > 0 && <span key={status} data-outcome={status}
                        style={{ height: (100 * bucket.counts[status] / max) + '%' }} />)}
                </button>;
            })}
        </div>
        <div className="pf-chart-axis"><span>{stamp(buckets[0].time)}</span><span>{stamp(buckets[buckets.length-1].time)}</span></div>
        {current && <div role="status">{stamp(current.time)} UTC · {statuses.filter(s => current.counts[s])
            .map(s => outcomes[s] + ' ' + current.counts[s]).join(' · ') || 'Нет операций'}</div>}
    </figure>;
}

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
    const [device, setDevice] = useState('');
    const [pages, setPages] = useState<string[]>(['']);
    const before = pages[pages.length-1];
    const query = new URLSearchParams({ days: String(days) });
    if (device) query.set('device_id', device);
    if (before) query.set('before', before);
    const { data, state } = useCollectionStream(query.toString());
    return <>
        <section className="pf-journal" aria-label="Статистика сбора">
            <div className="pf-journal-head"><h2>Статистика сбора</h2><div className="pf-filters">
                <label>Период<select aria-label="Период" value={days} onChange={e => { setDays(Number(e.target.value)); setPages(['']); }}>
                    <option value="1">24 часа</option><option value="7">7 дней</option></select></label>
                <label>Телефон<select aria-label="Телефон" value={device} onChange={e => { setDevice(e.target.value); setPages(['']); }}>
                    <option value="">Все телефоны</option>{devices.map(d => <option value={d.device_id} key={d.device_id}>{d.display_name}</option>)}
                </select></label>
            </div></div>
            <p className="pf-journal-live" data-state={state} role="status">{state === 'live' ? 'Поток подключён'
                : state === 'retry' ? 'Связь прервана · переподключение' : 'Подключение к журналу…'}</p>
            {data && <>
                <div className="pf-journal-counts">
                    <strong>Всего <b>{total(data.totals).toLocaleString('ru-RU')}</b></strong>
                    {statuses.map(s => <span key={s}><i data-outcome={s} />{outcomes[s]} <b>{data.totals[s].toLocaleString('ru-RU')}</b></span>)}
                </div>
                <Timeline buckets={data.buckets} days={days} />
                {data.phones.length > 0 && <figure className="pf-journal-phones">
                    <figcaption>Операции по телефонам</figcaption><ul>{data.phones.map(phone => <li key={phone.device_id ?? 'unknown'}>
                        <span>{phone.display_name ?? phone.device_id ?? 'Телефон не указан'}</span>
                        <span className="pf-volume"><i style={{width: (phone.n / data.phones[0].n * 100) + '%'}} /></span>
                        <b>{phone.n.toLocaleString('ru-RU')}</b>
                    </li>)}</ul>
                </figure>}
            </>}
        </section>
        {children}
        <section className="pf-journal" aria-label="Журнал операций">
            <h2>Журнал операций</h2>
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
                        <td><span className="pf-journal-outcome"><i data-outcome={row.outcome} />{outcomes[row.outcome]}</span></td>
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
