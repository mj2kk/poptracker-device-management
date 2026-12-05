import { LoaderCircle, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { base, post } from '@/features/farm/api/client';
import type { Device } from '@/features/farm/api/client';
const types = {
    PING: 'Проверка связи',
    GET_DEVICE_STATUS: 'Статус устройства',
    EXECUTE_TEST_TASK: 'Тест выполнения',
    COLLECT_TEST_DATA: 'Сбор тестовых данных',
    UI_TEST_SCENARIO: 'Тест интерфейса Farm',
};
export function TechnicalTask({
    device,
    created,
    onProblem,
}: {
    device: Device;
    created: (id: string) => void;
    onProblem: (message: string) => void;
}) {
    const [type, setType] = useState('PING'),
        [count, setCount] = useState('100'),
        [ms, setMs] = useState('1000');
    const [busy, setBusy] = useState(false),
        [error, setError] = useState('');
    const sending = useRef(false);
    async function submit(e: FormEvent) {
        e.preventDefault();
        if (sending.current) return;
        sending.current = true;
        setBusy(true);
        setError('');
        const payload =
            type === 'COLLECT_TEST_DATA'
                ? { dataset: 'synthetic_videos', record_count: Number(count) }
                : type === 'EXECUTE_TEST_TASK'
                  ? { duration_ms: Number(ms) }
                  : type === 'UI_TEST_SCENARIO'
                    ? { scenario: 'OWN_APP_BUTTON_AND_SCROLL_V1' }
                    : {};
        try {
            const r = await post<{ task_id: string }>(base + '/tasks', {
                target: device.device_id,
                type,
                payload,
            });
            created(r.task_id);
        } catch (e) {
            const message =
                e instanceof Error
                    ? e.message
                    : 'Не удалось подтвердить создание. Проверьте журнал заданий.';
            setError(message);
            onProblem(message);
        } finally {
            sending.current = false;
            setBusy(false);
        }
    }
    return (
        <form className="pf-technical" onSubmit={submit}>
            <label>
                Задание
                <select value={type} onChange={(e) => setType(e.target.value)}>
                    {Object.entries(types).map(([v, t]) => (
                        <option key={v} value={v}>
                            {t}
                        </option>
                    ))}
                </select>
            </label>
            {type === 'COLLECT_TEST_DATA' && (
                <label>
                    Количество записей (10–100)
                    <input
                        type="number"
                        required
                        min={10}
                        max={100}
                        value={count}
                        onChange={(e) => setCount(e.target.value)}
                    />
                </label>
            )}
            {type === 'EXECUTE_TEST_TASK' && (
                <label>
                    Длительность, мс (0–5000)
                    <input
                        type="number"
                        required
                        min={0}
                        max={5000}
                        value={ms}
                        onChange={(e) => setMs(e.target.value)}
                    />
                </label>
            )}
            {type === 'UI_TEST_SCENARIO' && (
                <p>
                    На телефоне должен быть открыт тестовый экран Farm и включена его служба
                    специальных возможностей.
                </p>
            )}
            {error && (
                <p role="alert" className="pf-error-text">
                    {error}
                </p>
            )}
            <footer>
                <button
                    className="pf-btn pf-primary"
                    disabled={busy || device.status === 'revoked'}
                >
                    {busy ? <LoaderCircle className="pf-spin" size={16} /> : <Plus size={16} />}
                    Поставить в очередь
                </button>
            </footer>
        </form>
    );
}
