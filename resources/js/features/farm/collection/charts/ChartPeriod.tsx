import { useState } from 'react';
import { CollectionSelect } from './CollectionControls';

const periods = [
    { value: '5m', label: '5 минут' },
    { value: '15m', label: '15 минут' },
    { value: '1h', label: '1 час' },
    { value: 'today', label: 'Сегодня' },
    { value: '7d', label: '7 дней' },
    { value: '30d', label: '30 дней' },
    { value: 'month', label: 'Этот месяц' },
    { value: 'custom', label: 'Диапазон дат' },
];
const steps = [
    { value: '0', label: 'Авто' },
    { value: '300', label: '5 мин' },
    { value: '900', label: '15 мин' },
    { value: '3600', label: '1 час' },
    { value: '14400', label: '4 часа' },
    { value: '86400', label: '1 день' },
];
export type ChartRange = { period: string; step: string; from: string; to: string };
export const initialRange: ChartRange = { period: 'today', step: '0', from: '', to: '' };
export const chartZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid';
function localDay(offset: number) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, '0'),
        String(d.getDate()).padStart(2, '0'),
    ].join('-');
}
export function rangeLabel(range: ChartRange) {
    return range.period === 'custom'
        ? range.from + ' — ' + range.to
        : periods.find((p) => p.value === range.period)?.label;
}
function stepChoices(period: string) {
    const limit: Record<string, number> = { '5m': 300, '15m': 900, '1h': 3600 };
    return steps.filter((s) => Number(s.value) <= (limit[period] ?? 86400));
}
export function ChartPeriod({
    range,
    onChange,
}: {
    range: ChartRange;
    onChange: (range: ChartRange) => void;
}) {
    const [editing, setEditing] = useState(false);
    const [from, setFrom] = useState(() => localDay(-6));
    const [to, setTo] = useState(() => localDay(0));
    const today = localDay(0);
    function choose(period: string) {
        setEditing(period === 'custom');
        if (period === 'custom') return;
        const step = stepChoices(period).some((s) => s.value === range.step) ? range.step : '0';
        onChange({ ...range, period, step });
    }
    return (
        <div className="pf-chart-periods">
            <CollectionSelect
                label="Период графика"
                value={editing ? 'custom' : range.period}
                options={periods}
                onChange={choose}
            />
            <CollectionSelect
                label="Шаг"
                value={range.step}
                options={stepChoices(range.period)}
                onChange={(step) => onChange({ ...range, step })}
            />
            {(editing || range.period === 'custom') && (
                <form
                    className="pf-chart-dates"
                    onSubmit={(event) => {
                        event.preventDefault();
                        onChange({ ...range, period: 'custom', from, to });
                        setEditing(false);
                    }}
                >
                    <label>
                        С{' '}
                        <input
                            aria-label="Начало диапазона"
                            type="date"
                            required
                            min="1970-01-01"
                            max={to || today}
                            value={from}
                            onChange={(e) => setFrom(e.target.value)}
                        />
                    </label>
                    <label>
                        По{' '}
                        <input
                            aria-label="Конец диапазона"
                            type="date"
                            required
                            min={from || '1970-01-01'}
                            max={today}
                            value={to}
                            onChange={(e) => setTo(e.target.value)}
                        />
                    </label>
                    <button type="submit" className="pf-btn">
                        Применить
                    </button>
                </form>
            )}
        </div>
    );
}
