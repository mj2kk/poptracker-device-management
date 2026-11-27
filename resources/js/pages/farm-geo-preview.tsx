import { useRef, useState } from 'react';
import { base, FarmHttpError, post } from './farm-api';

export function GeoRunLaunch({ offline, paused, device, proxyReady, active, created, onProblem }: {
    offline: boolean; paused: boolean; device: string; proxyReady: boolean | null;
    active: string | null; created: (id: string) => void; onProblem: (message: string) => void;
}) {
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const intent = useRef<string | null>(null);
    const [error, setError] = useState('');
    const key = 'farm.geo.run.' + device;

    async function start() {
        if (pending.current || offline || paused || active || proxyReady === false) return;
        pending.current = true;
        setBusy(true);
        setError('');
        try {
            // An interrupted POST may already have started the server-side session.
            let saved: string | null = null;
            try { saved = sessionStorage.getItem(key); } catch { /* Keep the in-memory request ID. */ }
            intent.current ??= saved ?? crypto.randomUUID();
            try { sessionStorage.setItem(key, intent.current); } catch { /* In-memory fallback. */ }
            const result = await post<{run_id:string}>(base + '/production/jobs', {
                type: 'VALIDATE_GEO', mode: 'continuous', device_id: device, request_id: intent.current,
            });
            intent.current = null;
            try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
            created(result.run_id);
        } catch (e) {
            if (e instanceof FarmHttpError && [403,404,409,419,422].includes(e.status)) {
                intent.current = null;
                try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
            }
            const reason=e instanceof Error ? e.message : 'Сервер не подтвердил запуск.';
            setError(reason);
            onProblem(reason);
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }

    const reason = active ? 'Сбор уже идёт. Результаты партий появляются в журнале.'
        : paused ? 'Очередь Farm приостановлена.' : proxyReady === false ? 'Телефон ещё не подтвердил назначенный прокси.' : '';
    return <section className="pf-geo-preview">
        <p>До 10 авторов без GEO в партии и два контрольных аккаунта. Следующая партия отправится после ответа. При таймауте сбор остановится.</p>
        <button type="button" className="pf-btn pf-primary" onClick={() => void start()}
            disabled={offline || paused || busy || !!active || proxyReady === false}>
            {busy ? 'Запускаем…' : active ? 'Сбор запущен' : 'Запустить сбор GEO'}
        </button>
        {reason && <p role="status">{reason}</p>}
        {error && <p role="alert" className="pf-detail-reason">{error}</p>}
    </section>;
}
