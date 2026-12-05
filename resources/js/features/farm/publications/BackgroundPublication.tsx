import { Pause, Play, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { base, post } from '@/features/farm/api/client';
import type { BackgroundPublication } from '@/features/farm/sessions/SessionLog';

export function BackgroundPublicationControl({
    device,
    state,
    connected,
    onProblem,
}: {
    device: string;
    state: BackgroundPublication;
    connected: boolean;
    onProblem: (s: string) => void;
}) {
    const pending = useRef(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [ack, setAck] = useState<{
        device: string;
        before: BackgroundPublication;
        after: BackgroundPublication;
    } | null>(null);
    const current = ack?.device === device && ack.before === state ? ack.after : state;
    useEffect(() => setError(''), [device, state.action, state.message, state.device_hold]);
    async function send() {
        if (pending.current || !current.action || !connected) return;
        pending.current = true;
        setBusy(true);
        setError('');
        try {
            const result = await post<BackgroundPublication>(base + '/production/jobs', {
                type: 'AUTHOR_PUBLICATIONS_PROBE_V1',
                mode: current.action,
                device_id: device,
                expected_run_id: current.run_id,
                ...(current.action === 'cancel' ? { request_id: current.request_id } : {}),
            });
            setAck({ device, before: state, after: result });
        } catch (e) {
            const message = e instanceof Error ? e.message : 'Сервер не подтвердил команду.';
            setError(message);
            onProblem(message);
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }
    const pause = current.action === 'pause';
    const cancel = current.action === 'cancel';
    const Icon = cancel ? X : pause ? Pause : Play;
    return (
        <section className="pf-geo-preview">
            <p>Фоновое приложение проверяет до 10 роликов на автора без открытия TikTok.</p>
            <button
                type="button"
                className={'pf-btn pf-geo-toggle ' + (pause ? 'is-running' : 'is-stopped')}
                disabled={busy || !connected || !current.action}
                onClick={() => void send()}
                aria-busy={busy}
            >
                <Icon size={16} aria-hidden="true" />
                {busy
                    ? 'Отправляем…'
                    : cancel
                      ? 'Отменить заявку'
                      : pause
                        ? 'Поставить сбор видео на паузу'
                        : 'Запустить сбор видео'}
            </button>
            <p role="status">
                {current.message}
                {current.device_hold && ' ' + current.device_hold}
            </p>
            {current.action === 'start' && (
                <p>Если выдача приостановлена, Farm сохранит заявку до восстановления.</p>
            )}
            {error && <p role="alert">{error}</p>}
        </section>
    );
}
