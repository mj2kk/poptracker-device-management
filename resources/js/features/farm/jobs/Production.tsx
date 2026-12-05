import {
    Activity,
    ChartNoAxesColumnIncreasing,
    ChevronRight,
    Globe2,
    MessagesSquare,
    Radio,
    ScanSearch,
    Sparkles,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { base, FarmHttpError, post } from '@/features/farm/api/client';
import type { Device } from '@/features/farm/api/client';
import { CommandDialog } from './CommandDialog';
import { FeedDialog, feedIntentKey, readFeedIntent } from './FeedDialog';
import type { FeedIntent, FeedSelection } from './FeedDialog';
import { commandLabels, displayCount } from './ProductionView';
import type { CollectionCommand, Job, JobState } from './ProductionView';

export { commandLabels } from './ProductionView';

const icons: Record<string, typeof Radio> = {
    IMPORT_FEED: Radio,
    VALIDATE_GEO: Globe2,
    DISCOVER_VIDEOS: ScanSearch,
    REFRESH_METRICS: ChartNoAxesColumnIncreasing,
    EVALUATE_VIDEO: Sparkles,
    COLLECT_COMMENTS: MessagesSquare,
};

type OverviewField =
    | 'za_authors'
    | 'geo_candidates'
    | 'videos'
    | 'observations'
    | 'ai_selected'
    | 'commented_videos';
export type ProductionSnapshot = {
    pending_enrollments?: import('@/features/farm/devices/EnrollmentCode').PendingEnrollment[];
    sampled_at: string;
    summary_at: string | null;
    devices: Device[];
    overview: Record<OverviewField, number | null>;
    status: Record<JobState, number> & { paused: boolean; last_success_at: string | null };
    commands: CollectionCommand[];
    jobs: Job[];
    analytics: {
        available: boolean;
        reason: string | null;
        pending_targets: number | null;
        model: string | null;
    };
    can_develop: boolean;
};

export function ServerCommands({
    data,
    device,
    live,
    refresh,
    onQueued,
    onProblem,
}: {
    data: ProductionSnapshot | null;
    device: Device;
    live: boolean;
    refresh: () => Promise<void>;
    onQueued: (message: string, id?: string) => void;
    onProblem: (message: string) => void;
}) {
    const [busy, setBusy] = useState<string | null>(null);
    const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null);
    const activeMutation = useRef(false);
    const [feedIntent, setFeedIntent] = useState<FeedIntent | null>(readFeedIntent);
    const [feedOpen, setFeedOpen] = useState(false);
    const [selection, setSelection] = useState<string | null>(null);
    const [logVersion, setLogVersion] = useState(0);
    const commands = [...(data?.commands ?? [])];
    if (data?.analytics) {
        commands.push({
            type: 'EVALUATE_VIDEO',
            label: commandLabels.EVALUATE_VIDEO,
            description: '',
            available: data.analytics.available,
            reason: data.analytics.reason,
            pending_targets: null,
            last_run_at: null,
            last_result: null,
            progress: null,
        });
    }
    const orderedCommands = Object.keys(commandLabels)
        .filter((type) => type !== 'VALIDATE_GEO')
        .map((type) => commands.find((command) => command.type === type))
        .filter((command): command is CollectionCommand => command != null);
    const command = commands.find((item) => item.type === selection);
    const Icon = icons[selection ?? ''] ?? Activity;
    const status = data?.status;
    const isFeed = command?.source_mode === 'apify';
    const retry = isFeed && feedIntent != null;
    const unavailable =
        isFeed && feedIntent?.origin_device_id && feedIntent.origin_device_id !== device.device_id
            ? 'Предыдущий запрос ожидает подтверждения в карточке другого телефона.'
            : !live
              ? 'Нет связи с сервером.'
              : retry
                ? null
                : status?.paused
                  ? 'Очередь на паузе.'
                  : command && !command.available
                    ? command.reason || 'Команда временно недоступна.'
                    : isFeed && !command?.pricing
                      ? 'Не удалось получить стоимость сбора.'
                      : null;

    function needsGeoSource(item: CollectionCommand) {
        return (
            live &&
            !status?.paused &&
            item.type === 'VALIDATE_GEO' &&
            !item.available &&
            item.unavailable_code === 'geo_source_unavailable'
        );
    }

    async function change(
        key: string,
        path: string,
        body: object,
        success: string,
        feedSelection?: FeedSelection,
    ) {
        if (!live || activeMutation.current) return;
        const apify = !!feedSelection;
        if (feedSelection) {
            try {
                const intent = feedIntent ?? {
                    request_id: crypto.randomUUID(),
                    origin_device_id: device.device_id,
                    ...feedSelection,
                };
                sessionStorage.setItem(feedIntentKey, JSON.stringify(intent));
                setFeedIntent(intent);
                body = { ...body, source: 'apify', ...intent };
            } catch {
                setNotice({
                    message: 'Для запуска разрешите сайту хранить данные этой вкладки.',
                    error: true,
                });
                return;
            }
        }
        activeMutation.current = true;
        setBusy(key);
        setNotice(null);
        try {
            const response = await post<{ queued?: number; job_id?: string }>(
                base + '/production/' + path,
                {
                    ...body,
                    ...(path === 'jobs' || path === 'evaluations'
                        ? { origin_device_id: device.device_id }
                        : {}),
                },
            );
            if (apify) {
                sessionStorage.removeItem(feedIntentKey);
                setFeedIntent(null);
            }
            const message =
                apify && response.queued === 0
                    ? 'Этот запуск уже принят. Результат появится в истории заданий.'
                    : typeof response.queued === 'number'
                      ? success + ' Заданий в очереди · ' + displayCount(response.queued)
                      : success;
            setNotice({ message, error: false });
            if (path === 'jobs' || path === 'evaluations') {
                setSelection(null);
                onQueued(message, response.job_id);
            }
        } catch (error) {
            const rejected =
                error instanceof FarmHttpError &&
                [401, 403, 404, 409, 419, 422, 429].includes(error.status);
            if (apify && rejected) {
                sessionStorage.removeItem(feedIntentKey);
                setFeedIntent(null);
            }
            const failure =
                apify && !rejected
                    ? 'Запуск не подтверждён. Проверьте отправленный запрос этой же кнопкой.'
                    : error instanceof Error
                      ? error.message
                      : 'Не удалось подтвердить действие. Проверьте историю заданий.';
            setNotice({ message: failure, error: true });
            if (path === 'jobs' || path === 'evaluations') onProblem(failure);
        } finally {
            try {
                await refresh();
                setLogVersion((previous) => previous + 1);
            } finally {
                activeMutation.current = false;
                setBusy(null);
            }
        }
    }

    function launch() {
        if (!command || unavailable || busy) return;
        if (isFeed && !feedIntent) {
            setFeedOpen(true);
        } else if (command.type === 'EVALUATE_VIDEO') {
            void change(command.type, 'evaluations', {}, 'Видео переданы на оценку.');
        } else {
            void change(
                command.type,
                'jobs',
                { type: command.type },
                'Запрос принят.',
                retry ? (feedIntent ?? undefined) : undefined,
            );
        }
    }

    function cancel(job: Job) {
        void change(
            job.id,
            'jobs/' + encodeURIComponent(job.id) + '/cancel',
            {},
            'Задание отменено.',
        );
    }

    const actionLabel = retry
        ? 'Проверить отправленный запрос'
        : isFeed
          ? 'Выбрать количество'
          : command?.type === 'EVALUATE_VIDEO'
            ? 'Оценить видео'
            : 'Запустить';

    return (
        <div className="pf-server-commands">
            {status && (
                <button
                    type="button"
                    className="pf-btn"
                    disabled={!live || busy !== null}
                    onClick={() =>
                        void change(
                            'queue',
                            'queue',
                            { paused: !status.paused },
                            status.paused ? 'Очередь возобновлена.' : 'Очередь на паузе.',
                        )
                    }
                >
                    {status.paused ? 'Возобновить очередь Farm' : 'Приостановить очередь Farm'}
                </button>
            )}
            {!selection && notice && <p role="status">{notice.message}</p>}
            {command && (
                <CommandDialog
                    key={command.type}
                    command={command}
                    devices={data?.devices ?? []}
                    icon={<Icon size={20} aria-hidden="true" />}
                    close={() => {
                        setSelection(null);
                        setNotice(null);
                    }}
                    action={launch}
                    actionLabel={actionLabel}
                    disabledReason={unavailable}
                    needsSource={needsGeoSource(command)}
                    busy={busy !== null}
                    offline={!live}
                    notice={notice}
                    version={logVersion}
                    cancel={cancel}
                />
            )}
            {feedOpen && command?.pricing && (
                <FeedDialog
                    pricing={command.pricing}
                    close={() => setFeedOpen(false)}
                    disabledReason={unavailable}
                    confirm={(chosen) => {
                        setFeedOpen(false);
                        void change(
                            command.type,
                            'jobs',
                            { type: command.type },
                            'Сбор ленты поставлен в очередь.',
                            chosen,
                        );
                    }}
                />
            )}
            {notice && !command && (
                <div
                    className={'pf-notice ' + (notice.error ? 'pf-error' : '')}
                    role={notice.error ? 'alert' : 'status'}
                >
                    {notice.message}
                </div>
            )}

            <section className="pf-actions" aria-label="Команды">
                <h3>Задания сервера</h3>
                <ul className="pf-action-list">
                    {orderedCommands.map((item) => {
                        const ActionIcon = icons[item.type];
                        return (
                            <li key={item.type}>
                                <button
                                    type="button"
                                    className="pf-action-row"
                                    aria-haspopup="dialog"
                                    onClick={() => {
                                        setNotice(null);
                                        setSelection(item.type);
                                    }}
                                >
                                    <span className="pf-action-icon">
                                        <ActionIcon size={18} aria-hidden="true" />
                                    </span>
                                    <span className="pf-action-name">
                                        {commandLabels[item.type]}
                                        {needsGeoSource(item) && (
                                            <small className="pf-action-hint">
                                                Источник не подключён
                                            </small>
                                        )}
                                    </span>
                                    <ChevronRight size={18} aria-hidden="true" />
                                </button>
                            </li>
                        );
                    })}
                </ul>
                {!orderedCommands.length && (
                    <p className="pf-empty">
                        {data ? 'Команды пока недоступны.' : 'Загружаем команды…'}
                    </p>
                )}
            </section>
        </div>
    );
}
