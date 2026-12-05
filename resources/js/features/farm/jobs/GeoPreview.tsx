import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { base, FarmHttpError, post } from '@/features/farm/api/client';
import type { RunControl } from '@/features/farm/sessions/SessionLog';

export function isPublicationClaimError(message: string) {
    return (
        message === 'Телефон ещё не подтвердил недельный сбор публикаций.' ||
        message.startsWith('Телефон не подтвердил сбор ссылки.') ||
        message === 'Ожидаем свежий запрос задания от телефона.'
    );
}

export function RunLaunch({
    type,
    offline,
    paused,
    device,
    proxyReady,
    capabilityReady,
    control,
    created,
    onProblem,
}: {
    type: 'VALIDATE_GEO' | 'PUBLICATION_LINK_V1' | 'AUTHOR_PUBLICATIONS_V1';
    offline: boolean;
    paused: boolean;
    device: string;
    proxyReady: boolean | null;
    capabilityReady?: boolean;
    control: RunControl | null | undefined;
    created: (id: string, message: string) => void;
    onProblem: (message: string) => void;
}) {
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const intent = useRef<string | null>(null);
    const [ack, setAck] = useState<{ previous: string | null; result: RunControl } | null>(null);
    const [error, setError] = useState('');
    const geo = type === 'VALIDATE_GEO';
    const weekly = type === 'AUTHOR_PUBLICATIONS_V1';
    const collection = geo ? 'сбор GEO' : weekly ? 'сбор видео' : 'сбор ссылок';
    const key =
        (geo ? 'farm.geo.run.' : weekly ? 'farm.week.publication.run.' : 'farm.publication.run.') +
        device;

    useEffect(() => {
        if (capabilityReady)
            setError((previous) => (isPublicationClaimError(previous) ? '' : previous));
    }, [capabilityReady]);
    const confirmedId = control?.run_id;
    useEffect(() => {
        if (!confirmedId) return;
        if (intent.current === confirmedId) intent.current = null;
        try {
            if (sessionStorage.getItem(key) === confirmedId) sessionStorage.removeItem(key);
        } catch {
            /* Storage is optional across reloads. */
        }
    }, [key, confirmedId]);

    // Older stream frames can arrive after a successful POST. Prefer its receipt until the stream catches up.
    let current = control;
    if (
        ack &&
        (!control ||
            (control.run_id === ack.result.run_id && control.revision < ack.result.revision) ||
            (control.run_id !== ack.result.run_id && control.run_id === ack.previous))
    )
        current = ack.result;
    const running = current?.state === 'running';
    const draining = current?.state === 'pausing';
    const suspended = current?.state === 'paused';
    const mode = running ? 'pause' : suspended ? 'resume' : 'continuous';
    const legacy = type === 'PUBLICATION_LINK_V1';
    const disabled =
        busy ||
        control === undefined ||
        draining ||
        (legacy && !running) ||
        (!running && (offline || paused || proxyReady === false || capabilityReady === false));
    const label =
        legacy && !running && !draining
            ? 'Предыдущий сбор остановлен'
            : draining
              ? 'Ждём последний ответ'
              : running
                ? 'Поставить на паузу'
                : suspended
                  ? 'Продолжить ' + collection
                  : 'Запустить ' + collection;
    function clearIntent() {
        intent.current = null;
        try {
            sessionStorage.removeItem(key);
        } catch {
            /* Storage is optional. */
        }
    }
    async function toggle() {
        if (pending.current || disabled) return;
        pending.current = true;
        setBusy(true);
        setError('');
        try {
            let result: RunControl;
            const url = base + '/production/jobs';
            if (mode === 'continuous') {
                let saved: string | null = null;
                try {
                    saved = sessionStorage.getItem(key);
                } catch {
                    /* Use memory when storage is unavailable. */
                }
                intent.current ??= saved ?? crypto.randomUUID();
                try {
                    sessionStorage.setItem(key, intent.current);
                } catch {
                    /* Keep the in-memory ID. */
                }
                const reply = await post<{
                    run_id: string;
                    state?: string;
                    status?: string;
                    revision?: number;
                }>(url, { type, mode, device_id: device, request_id: intent.current });
                const state = reply.state ?? reply.status;
                if (!reply.run_id || !state) throw new Error('Сервер не подтвердил запуск сбора.');
                result = { run_id: reply.run_id, state, revision: reply.revision ?? 0 };
                clearIntent();
            } else {
                if (!current) return;
                result = await post<RunControl>(url, {
                    type,
                    mode,
                    device_id: device,
                    run_id: current.run_id,
                    revision: current.revision,
                });
            }
            setAck({ previous: current?.run_id ?? null, result });
            created(
                result.run_id,
                result.state === 'pausing'
                    ? 'Ждём последний ответ телефона.'
                    : result.state === 'paused'
                      ? 'Сбор на паузе.'
                      : result.state === 'running'
                        ? 'Сбор запущен.'
                        : 'Сессия завершена. Подробности в журнале.',
            );
        } catch (e) {
            if (
                mode === 'continuous' &&
                e instanceof FarmHttpError &&
                [403, 404, 409, 419, 422].includes(e.status)
            )
                clearIntent();
            const reason = e instanceof Error ? e.message : 'Сервер не подтвердил команду.';
            setError(reason);
            onProblem(reason);
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }
    const reason = draining
        ? 'Телефон завершает выданное задание. Ответ появится в журнале.'
        : running
          ? geo
              ? 'Сбор идёт. Можно остановиться после текущей партии.'
              : weekly
                ? 'Пауза дождётся ответа по текущей странице профиля.'
                : 'Сбор идёт. Пауза дождётся ответа по текущему автору.'
          : offline
            ? 'Для запуска телефон должен быть онлайн.'
            : paused
              ? 'Очередь Farm приостановлена.'
              : proxyReady === false
                ? 'Телефон ещё не подтвердил назначенный прокси.'
                : weekly && capabilityReady === false
                  ? 'Ждём подтверждения недельного сбора от телефона. Проверьте версию Farm и службу «Farm · Ссылка на ролик».'
                  : capabilityReady === false
                    ? 'Ждём подтверждения сбора ссылок от Farm. Кнопка включится автоматически. Если ожидание затянулось, проверьте службу «Farm · Ссылка на ролик» на телефоне.'
                    : '';
    return (
        <section className="pf-geo-preview">
            <p>
                {geo
                    ? 'До 10 авторов без GEO за раз. Следующая партия отправится после ответа.'
                    : weekly
                      ? 'Собираем видео за семь суток до запуска у авторов с последней меткой региона ZA. Если профиль недоступен, переходим к следующему автору.'
                      : 'Сервер выбирает по одному автору из базы, для которого ещё нет ссылки. Телефон возвращает ссылку на первый ролик.'}
            </p>
            <button
                type="button"
                className={
                    'pf-btn pf-geo-toggle ' +
                    (draining ? 'is-draining' : running ? 'is-running' : 'is-stopped')
                }
                onClick={() => void toggle()}
                disabled={disabled}
                aria-busy={busy}
                aria-label={running ? 'Поставить ' + collection + ' на паузу' : label}
            >
                {running || draining ? (
                    <Pause size={16} aria-hidden="true" />
                ) : (
                    <Play size={16} aria-hidden="true" />
                )}
                {busy ? 'Отправляем…' : label}
            </button>
            {reason && <p role="status">{reason}</p>}
            {error && (
                <p role="alert" className="pf-detail-reason">
                    {error}
                </p>
            )}
        </section>
    );
}
