import { Activity, Check, CircleAlert, Clock3, FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { base, shortTime } from '@/features/farm/api/client';
import { commandLabels } from '@/features/farm/jobs/ProductionView';
import { publicationUrl } from '@/features/farm/publications/PublicationLink';
import {
    WeekPublicationLog,
    type WeekPublicationRun,
} from '@/features/farm/publications/WeekPublications';

export type Session = {
    id: string;
    type: string;
    source: 'phone' | 'server';
    created_at: string;
    status: string;
};
type Observation = {
    uid: string;
    vid: string;
    username: string | null;
    role: string;
    region: string | null;
};
type Batch = {
    control_count: number;
    task_status: string | null;
    seq: number;
    target_count: number;
    sent_at: string | null;
    ended_at: string | null;
    created_at: string;
    error: string | null;
    observations: Observation[] | null;
    known_count: number | null;
};
type Detail = Session & {
    batches?: Batch[];
    totals?: { batches: number; answered: number; known: number };
    reason?: string | null;
    started_at?: string | null;
    received_at?: string | null;
    finished_at?: string | null;
    error?: string | null;
    error_code?: string | null;
    summary?: string | null;
    observations?: Observation[];
    facts?: Record<string, string | number | boolean>;
    cursor_position?: number;
    total?: number | null;
    written?: number;
    rejected?: number;
};
export type RunControl = { run_id: string; state: string; revision: number };
type PublicationBatch = {
    seq: number;
    username: string;
    created_at: string;
    sent_at: string | null;
    received_at: string | null;
    ended_at: string | null;
    task_status: string;
    error: string | null;
    url: string | null;
};
type PublicationRun = Session & {
    totals: { authors: number; answered: number; links: number };
    batches: PublicationBatch[];
    reason: string | null;
    finished_at: string | null;
};
type JournalDetail = Detail | PublicationRun | WeekPublicationRun;
function isWeekPublicationRun(run: JournalDetail): run is WeekPublicationRun {
    return run.type === 'WEEK_PUBLICATION_RUN';
}
function isPublicationRun(run: JournalDetail): run is PublicationRun {
    return run.type === 'PUBLICATION_RUN';
}
export type BackgroundPublication = {
    run_id: string | null;
    action: 'start' | 'pause' | 'cancel' | null;
    request_id: string | null;
    message: string;
    device_hold: string | null;
};
type Snapshot = {
    background_publication?: BackgroundPublication | null;
    geo_control: RunControl | null;
    publication_control?: RunControl | null;
    publication_capability_ready?: boolean;
    active_geo_run?: string | null;
    week_publication_control?: RunControl | null;
    week_publication_capability_ready?: boolean;
    sessions: Session[];
    selected: JournalDetail | null;
    proxy_ready: boolean | null;
    rethink_status?: { state: string; reported_at: string; fresh: boolean } | null;
};
const names: Record<string, string> = {
    ...commandLabels,
    GEO_RUN: 'Сбор GEO по партиям',
    FRESH_AUTHOR_GEO_V1: 'Проверка региона авторов',
    ARCHIVE_COMMENTS_V1: 'Проверка комментариев',
    PUBLICATION_LINK_V1: 'Ссылка на ролик',
    PUBLICATION_RUN: 'Первый ролик каждого автора',
    WEEK_PUBLICATION_RUN: 'Видео авторов за 7 дней',
    PING: 'Проверка связи',
    GET_DEVICE_STATUS: 'Статус устройства',
    EXECUTE_TEST_TASK: 'Тест выполнения',
    UI_TEST_SCENARIO: 'Тест интерфейса',
    COLLECT_TEST_DATA: 'Сбор тестовых данных',
};
const states: Record<string, string> = {
    pausing: 'Ждём последний ответ',
    paused: 'На паузе',
    queued: 'В очереди',
    pending: 'В очереди',
    leased: 'На телефоне',
    running: 'В работе',
    succeeded: 'Завершено',
    completed: 'Завершено',
    failed: 'Ошибка',
    blocked: 'Остановлено',
    cancelled: 'Отменено',
    expired: 'Истекло время',
};
const fields: Record<string, string> = {
    pong: 'Ответ на проверку связи',
    agent_version: 'Сборка Farm',
    model: 'Модель',
    android_version: 'Android',
    duration_ms: 'Задано, мс',
    elapsed_ms: 'Выполнено за, мс',
    record_count: 'Записей',
    status: 'Состояние',
    completed: 'Выполнено',
    battery_percent: 'Заряд, %',
    is_charging: 'На зарядке',
    comments: 'Комментариев',
    steps: 'Шагов',
};
// device и session определяют подписку. При открытии другого устройства создаётся новый поток.
export function useSessionStream(device: string, session: string, before: number | null) {
    const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
    const [connection, setConnection] = useState('Подключение…');
    useEffect(() => {
        let source: EventSource | null = null;
        let retry: number | undefined;
        let disposed = false;
        setSnapshot(null);
        function stop() {
            source?.close();
            source = null;
            window.clearTimeout(retry);
        }
        function open() {
            stop();
            if (disposed || document.hidden) return;
            const query = new URLSearchParams();
            if (session) query.set('session_id', session);
            if (session && before !== null) query.set('before_batch', String(before));
            const stream = new EventSource(
                base + '/devices/' + encodeURIComponent(device) + '/sessions?' + query,
            );
            source = stream;
            stream.addEventListener('sessions', (e) => {
                if (stream !== source) return;
                try {
                    setSnapshot(JSON.parse(e.data));
                    setConnection('В эфире');
                } catch {
                    reconnect(true);
                }
            });
            function reconnect(error: boolean) {
                if (stream !== source) return;
                stop();
                if (error) setConnection('Восстанавливаем связь…');
                retry = window.setTimeout(open, error ? 3000 : 1200);
            }
            stream.addEventListener('cycle', () => reconnect(false));
            stream.addEventListener('interrupted', () => reconnect(true));
            stream.onerror = () => reconnect(true);
        }
        function visibility() {
            if (document.hidden) stop();
            else open();
        }
        setConnection('Подключение…');
        open();
        document.addEventListener('visibilitychange', visibility);
        return () => {
            disposed = true;
            stop();
            document.removeEventListener('visibilitychange', visibility);
        };
    }, [device, session, before]);
    return { snapshot, connection };
}

function GeoRunLog({
    run,
    before,
    page,
}: {
    run: Detail;
    before: number | null;
    page: (id: string, n: number | null) => void;
}) {
    const batches = run.batches ?? [];
    const totals = run.totals;
    const first = batches[0]?.seq ?? 0;
    return (
        <section className="pf-session-detail">
            <div className="pf-session-meta">
                <strong>Сбор GEO по партиям</strong>
                <span>{states[run.status] ?? run.status}</span>
            </div>
            {totals && (
                <p>
                    Обработано авторов: {totals.answered}. С GEO: {totals.known}. Без региона:{' '}
                    {totals.answered - totals.known}.
                </p>
            )}
            <div className="pf-batch-pages">
                {first > 1 && (
                    <button className="pf-more" onClick={() => page(run.id, first)}>
                        Предыдущие партии
                    </button>
                )}
                {before !== null && (
                    <button className="pf-more" onClick={() => page(run.id, null)}>
                        К последним партиям
                    </button>
                )}
            </div>
            {batches.map((b) => (
                <section className="pf-batch-log" key={b.seq}>
                    <h3>Партия {b.seq}</h3>
                    <ol className="pf-events">
                        <li>
                            <Check size={15} />
                            <span>
                                {b.sent_at
                                    ? 'Передали телефону'
                                    : b.task_status === 'cancelled'
                                      ? 'Снята до отправки'
                                      : b.ended_at
                                        ? 'Не передана'
                                        : 'В очереди'}{' '}
                                · авторов {b.target_count}
                                {b.control_count > 0 && ', контролей ' + b.control_count}
                            </span>
                            <time>{shortTime(b.sent_at ?? b.ended_at ?? b.created_at, true)}</time>
                        </li>
                        {b.observations && (
                            <li>
                                <Check size={15} />
                                <span>
                                    Ответ записан · с GEO {b.known_count}, без региона{' '}
                                    {b.target_count - Number(b.known_count)}
                                </span>
                                <time>{shortTime(b.ended_at, true)}</time>
                            </li>
                        )}
                        {b.error && (
                            <li className="is-problem">
                                <CircleAlert size={15} />
                                <span>{b.error}. Задание удалено из очереди.</span>
                                <time>{shortTime(b.ended_at, true)}</time>
                            </li>
                        )}
                    </ol>
                    {b.observations && (
                        <details className="pf-batch-result">
                            <summary>
                                Ответ по авторам{b.control_count > 0 && ' и контролям'} (
                                {b.observations.length})
                            </summary>
                            <ul>
                                {b.observations.map((o) => (
                                    <li key={o.uid}>
                                        <a
                                            href={
                                                o.username
                                                    ? 'https://www.tiktok.com/@' +
                                                      encodeURIComponent(o.username) +
                                                      '/video/' +
                                                      encodeURIComponent(o.vid)
                                                    : 'https://www.tiktok.com/share/video/' +
                                                      encodeURIComponent(o.vid)
                                            }
                                            target="_blank"
                                            rel="noopener noreferrer"
                                        >
                                            {o.username ? '@' + o.username : o.uid}
                                        </a>{' '}
                                        · {o.region ?? 'Нет данных'}
                                        {o.role === 'control' ? ' · контроль' : ''}
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}
                </section>
            ))}
            {!['running', 'pausing'].includes(run.status) && (
                <section className="pf-session-report">
                    <h3>
                        <FileText size={16} />
                        Отчёт по сессии
                    </h3>
                    <p>
                        {states[run.status]} · {shortTime(run.finished_at ?? null, true)}
                    </p>
                    <p>{run.reason}</p>
                    {totals && (
                        <p>
                            Партий: {totals.batches}. Получены ответы по {totals.answered} авторам.
                        </p>
                    )}
                </section>
            )}
        </section>
    );
}

function PublicationRunLog({
    run,
    before,
    page,
}: {
    run: PublicationRun;
    before: number | null;
    page: (id: string, n: number | null) => void;
}) {
    const first = run.batches[0]?.seq ?? 0;
    const terminal = !['running', 'pausing'].includes(run.status);
    return (
        <section className="pf-session-detail">
            <div className="pf-session-meta">
                <strong>{names.PUBLICATION_RUN}</strong>
                <span>{states[run.status] ?? run.status}</span>
            </div>
            <p>
                Авторов в сессии: {run.totals.authors} · Ответов: {run.totals.answered} · Ссылок:{' '}
                {run.totals.links}
            </p>
            <div className="pf-batch-pages">
                {first > 1 && (
                    <button className="pf-more" onClick={() => page(run.id, first)}>
                        Предыдущие авторы
                    </button>
                )}
                {before !== null && (
                    <button className="pf-more" onClick={() => page(run.id, null)}>
                        К последним авторам
                    </button>
                )}
            </div>
            {run.batches.map((batch) => {
                const url =
                    batch.task_status === 'succeeded'
                        ? publicationUrl(batch.url, batch.username)
                        : null;
                const failed = ['failed', 'expired'].includes(batch.task_status);
                return (
                    <section className="pf-batch-log" key={batch.seq}>
                        <h3>@{batch.username}</h3>
                        <ol className="pf-events">
                            <li>
                                <Check size={15} />
                                <span>Автор поставлен в очередь</span>
                                <time>{shortTime(batch.created_at, true)}</time>
                            </li>
                            {batch.sent_at && (
                                <li>
                                    <Check size={15} />
                                    <span>Задание выдано телефону</span>
                                    <time>{shortTime(batch.sent_at, true)}</time>
                                </li>
                            )}
                            {batch.received_at && (
                                <li>
                                    <Check size={15} />
                                    <span>Получен ответ телефона</span>
                                    <time>{shortTime(batch.received_at, true)}</time>
                                </li>
                            )}
                            {url && (
                                <li>
                                    <Check size={15} />
                                    <a href={url} target="_blank" rel="noopener noreferrer">
                                        Ссылка записана · открыть ролик
                                    </a>
                                    <time>{shortTime(batch.ended_at, true)}</time>
                                </li>
                            )}
                            {batch.task_status === 'succeeded' && !url && (
                                <li className="is-problem">
                                    <CircleAlert size={15} />
                                    <span>В ответе нет действительной ссылки на ролик.</span>
                                </li>
                            )}
                            {failed && (
                                <li className="is-problem">
                                    <CircleAlert size={15} />
                                    <span>{batch.error || states[batch.task_status]}</span>
                                    <time>{shortTime(batch.ended_at, true)}</time>
                                </li>
                            )}
                            {batch.task_status === 'cancelled' && (
                                <li>
                                    <Clock3 size={15} />
                                    <span>Снято с очереди до отправки</span>
                                    <time>{shortTime(batch.ended_at, true)}</time>
                                </li>
                            )}
                        </ol>
                    </section>
                );
            })}
            {terminal && (
                <section className="pf-session-report">
                    <h3>
                        <FileText size={16} />
                        Отчёт по сессии
                    </h3>
                    <p>
                        {states[run.status] ?? run.status}
                        {run.finished_at && ' · ' + shortTime(run.finished_at, true)}
                    </p>
                    {run.reason && <p>{run.reason}</p>}
                    <p>Сохранено ссылок: {run.totals.links}</p>
                </section>
            )}
        </section>
    );
}

function SessionDetail({ run }: { run: Detail }) {
    const done = run.status === 'succeeded' || run.status === 'completed';
    const stopped = ['failed', 'blocked', 'expired', 'cancelled'].includes(run.status);
    const phone = run.source === 'phone';
    const publication = run.type === 'PUBLICATION_LINK_V1';
    const username = run.facts?.username;
    const url = publication && done ? publicationUrl(run.facts?.url, username) : null;
    const events: { text: string; time?: string | null; problem?: boolean }[] = [
        { text: 'Задание принято в очередь', time: run.created_at },
    ];
    if (run.started_at)
        events.push({
            text: phone ? 'Задание выдано телефону' : 'Сервер начал обработку',
            time: run.started_at,
        });
    if (run.received_at)
        events.push({ text: 'Сервер получил ответ телефона', time: run.received_at });
    if (done) events.push({ text: 'Результат записан в базу', time: run.finished_at });
    if (stopped)
        events.push({
            text:
                run.error || (run.status === 'cancelled' ? 'Задание отменено' : states[run.status]),
            time: run.finished_at,
            problem: true,
        });
    const obs = run.observations;
    const targets = obs?.filter((o) => o.role === 'target') ?? [];
    const known = targets.filter((o) => o.region).length;
    return (
        <div className="pf-session-detail">
            <div className="pf-session-meta">
                <strong>{names[run.type] ?? run.type}</strong>
                <span>
                    {phone ? 'Телефон' : 'Сервер'} · {states[run.status] ?? run.status}
                </span>
            </div>
            {publication && typeof username === 'string' && <p>Профиль @{username}</p>}
            <ol className="pf-events">
                {events.map((e, i) => (
                    <li key={i} className={e.problem ? 'is-problem' : ''}>
                        {e.problem ? <CircleAlert size={15} /> : <Check size={15} />}
                        <span>{e.text}</span>
                        <time>{shortTime(e.time ?? null, true)}</time>
                    </li>
                ))}
            </ol>
            {(done || stopped) && (
                <section className="pf-session-report">
                    <h3>
                        <FileText size={16} />
                        Отчёт по сессии
                    </h3>
                    <p>
                        {states[run.status]} · <span title={run.id}>{run.id.slice(0, 8)}</span>
                    </p>
                    {obs && (
                        <>
                            <p>
                                <strong>
                                    Страна определена у {known} из {targets.length} авторов.
                                </strong>{' '}
                                Без региона — {targets.length - known}. Контрольных аккаунтов —{' '}
                                {obs.length - targets.length}.
                            </p>
                            <table>
                                <thead>
                                    <tr>
                                        <th>Автор / видео</th>
                                        <th>Регион</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {obs.map((o) => (
                                        <tr key={o.uid + '/' + o.vid}>
                                            <td>
                                                <a
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    href={
                                                        o.username
                                                            ? 'https://www.tiktok.com/@' +
                                                              encodeURIComponent(o.username) +
                                                              '/video/' +
                                                              encodeURIComponent(o.vid)
                                                            : 'https://www.tiktok.com/share/video/' +
                                                              encodeURIComponent(o.vid)
                                                    }
                                                >
                                                    {o.username ? '@' + o.username : o.vid}
                                                </a>
                                                {o.role === 'control' && <small>Контроль</small>}
                                            </td>
                                            <td>{o.region ?? 'Нет данных'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </>
                    )}
                    {stopped && run.error && <p>{run.error}</p>}
                    {run.summary && <p>{run.summary}</p>}
                    {publication &&
                        done &&
                        (url ? (
                            <a href={url} target="_blank" rel="noopener noreferrer">
                                Открыть ролик в TikTok
                            </a>
                        ) : (
                            <p>В отчёте нет действительной ссылки на ролик.</p>
                        ))}
                    {!publication && run.facts && (
                        <dl>
                            {Object.entries(run.facts).map(([k, v]) => (
                                <div key={k}>
                                    <dt>{fields[k] ?? k}</dt>
                                    <dd>{v === true ? 'Да' : v === false ? 'Нет' : String(v)}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </section>
            )}
            {!phone && (
                <p className="pf-server-progress">
                    Обработано {run.cursor_position ?? 0}
                    {run.total != null ? ' из ' + run.total : ''} · записано {run.written ?? 0} ·
                    отклонено {run.rejected ?? 0}
                </p>
            )}
        </div>
    );
}
export function SessionLog({
    snapshot,
    connection,
    selected,
    select,
    launchIssue,
    before,
    page,
}: {
    before: number | null;
    page: (id: string, n: number | null) => void;
    launchIssue: { message: string; at: string } | null;
    snapshot: Snapshot | null;
    connection: string;
    selected: string;
    select: (id: string) => void;
}) {
    const sessions = snapshot?.sessions ?? [];
    const pinned = snapshot?.selected;
    const options =
        pinned && !sessions.some((s) => s.id === pinned.id) ? [pinned, ...sessions] : sessions;
    return (
        <aside className="pf-session-log" aria-label="Журнал сессий">
            <header>
                <h2>
                    <Activity size={18} />
                    Журнал
                </h2>
                <span
                    role="status"
                    className={'pf-stream-status ' + (connection === 'В эфире' ? 'connected' : '')}
                >
                    {connection}
                </span>
            </header>
            {launchIssue && (
                <div className="pf-launch-error" role="alert">
                    <strong>Запуск не подтверждён</strong>
                    <p>{launchIssue.message}</p>
                    <time>{shortTime(launchIssue.at, true)}</time>
                </div>
            )}
            <label className="pf-session-picker">
                Сессия
                <select value={selected} onChange={(e) => select(e.target.value)}>
                    <option value="">Последняя сессия</option>
                    {selected && !options.some((s) => s.id === selected) && (
                        <option value={selected}>{selected.slice(0, 8)}</option>
                    )}
                    {options.map((s) => (
                        <option key={s.id} value={s.id}>
                            {names[s.type] ?? s.type} · {s.created_at.slice(5, 10)}{' '}
                            {shortTime(s.created_at)} · {s.id.slice(0, 6)}
                        </option>
                    ))}
                </select>
            </label>
            {pinned && isWeekPublicationRun(pinned) ? (
                <WeekPublicationLog
                    run={pinned}
                    stateLabel={states[pinned.status] ?? pinned.status}
                    before={before}
                    page={page}
                />
            ) : pinned && isPublicationRun(pinned) ? (
                <PublicationRunLog run={pinned} before={before} page={page} />
            ) : pinned?.type === 'GEO_RUN' ? (
                <GeoRunLog run={pinned} before={before} page={page} />
            ) : pinned ? (
                <SessionDetail run={pinned} />
            ) : (
                <p className="pf-session-empty">
                    <Clock3 size={17} />
                    {!snapshot
                        ? 'Загружаем события…'
                        : selected
                          ? 'Сессия недоступна для этого телефона.'
                          : 'У этого телефона пока нет сессий.'}
                </p>
            )}
        </aside>
    );
}
