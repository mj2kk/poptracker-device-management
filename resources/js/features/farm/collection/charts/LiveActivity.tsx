import { useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import uPlot from '@/third-party/uplot/uPlot';
import '@/third-party/uplot/uPlot.css';
import { formatCount, metrics, series, statuses } from './metrics';
import type { Metric, Outcome } from './metrics';

export type Activity = {
    start: number;
    end: number;
    step: number;
    zone: string;
    daily: number[] | null;
    rows: [number, Outcome, number][];
};
function interval(seconds: number) {
    if (seconds < 60) return seconds + ' с';
    if (seconds < 3600) return seconds / 60 + ' мин';
    if (seconds < 86400) return seconds / 3600 + ' ч';
    return seconds / 86400 + ' дн.';
}
function points(activity: Activity): [number[], ...number[][]] {
    const times =
        activity.daily ??
        Array.from(
            { length: Math.ceil((activity.end - activity.start) / activity.step) },
            (_, i) => activity.start + i * activity.step,
        );
    const values = series.map(() => Array<number>(times.length).fill(0));
    for (const [i, status, count] of activity.rows) {
        const col = statuses.indexOf(status) + 1;
        if (i >= 0 && i < times.length && col > 0) {
            values[0][i] += count;
            values[col][i] += count;
        }
    }
    return [times, ...values];
}
export function LiveActivity({
    activity,
    label,
    calendar,
}: {
    activity: Activity;
    label: string | undefined;
    calendar: boolean;
}) {
    const host = useRef<HTMLDivElement>(null);
    const chart = useRef<uPlot | null>(null);
    const [hidden, setHidden] = useState<Metric[]>([]);
    const [cursor, setCursor] = useState<number | null>(null);
    const data = useMemo(() => points(activity), [activity]);
    const totals = useMemo(
        () => series.map((_, i) => data[i + 1].reduce<number>((n, v) => n + (v ?? 0), 0)),
        [data],
    );
    const long = activity.end - activity.start >= 86400;
    const curve = calendar || activity.step >= 900;
    const seconds = activity.step < 60;
    const daily = activity.step >= 86400;
    const fmt = useMemo(() => {
        const make = (opts: Intl.DateTimeFormatOptions) =>
            new Intl.DateTimeFormat('ru-RU', { timeZone: activity.zone, ...opts });
        const date: Intl.DateTimeFormatOptions = { month: '2-digit', day: '2-digit' };
        const time: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
        return {
            axis: make({
                ...(long || daily ? date : {}),
                ...(daily ? {} : time),
                ...(seconds ? { second: '2-digit' } : {}),
            }),
            tip: make({ ...date, ...time, ...(seconds ? { second: '2-digit' } : {}) }),
        };
    }, [activity.zone, long, daily, seconds]);
    useEffect(() => {
        const node = host.current;
        if (!node) return;
        const plot = new uPlot(
            {
                width: Math.max(220, node.clientWidth),
                height: 224,
                legend: { show: false },
                select: { show: false, left: 0, top: 0, width: 0, height: 0 },
                cursor: { drag: { x: false, y: false }, y: false, points: { size: 7 } },
                scales: {
                    x: {
                        time: false,
                        range: (_u, min, max) =>
                            min === max
                                ? [min - activity.step / 2, max + activity.step / 2]
                                : [min, max],
                    },
                    y: { range: (_u, _min, max) => [0, Math.max(1, Math.ceil(max || 0))] },
                },
                axes: [
                    {
                        stroke: '#586380',
                        grid: { stroke: '#e9ecf6' },
                        ticks: { show: false },
                        size: 32,
                        space: 80,
                        splits: (u, _i, min, max) => {
                            const times = u.data[0];
                            const count = Math.max(2, Math.floor(u.width / (long ? 130 : 85)));
                            const stride = Math.max(1, Math.ceil(times.length / count));
                            const ticks: number[] = [];
                            for (let i = 0; i < times.length; i += stride) {
                                if (times[i] >= min && times[i] <= max) ticks.push(times[i]);
                            }
                            return ticks;
                        },
                        values: (_u, ticks) => ticks.map((t) => fmt.axis.format(t * 1000)),
                    },
                    {
                        stroke: '#586380',
                        grid: { stroke: '#e0e5f0' },
                        ticks: { show: false },
                        size: 38,
                        space: 35,
                        splits: (_u, _i, _min, max) => {
                            if (!Number.isFinite(max)) return [];
                            const step = Math.max(1, Math.ceil(max / 4));
                            return Array.from(
                                { length: Math.floor(max / step) + 1 },
                                (_, i) => i * step,
                            );
                        },
                    },
                ],
                series: [
                    {},
                    ...series.map(
                        (key) =>
                            ({
                                label: metrics[key].label,
                                stroke: metrics[key].color,
                                width: key === 'total' ? 2.5 : 1.6,
                                paths: curve ? uPlot.paths.spline?.() : undefined,
                                points: {
                                    show: (u) => u.data[0].length <= 12,
                                    size: 4,
                                    width: 0,
                                    fill: metrics[key].color,
                                },
                            }) as uPlot.Series,
                    ),
                ],
                hooks: {
                    setCursor: [
                        (u) =>
                            setCursor(
                                u.cursor.left != null && u.cursor.left >= 0
                                    ? (u.cursor.idx ?? null)
                                    : null,
                            ),
                    ],
                },
            },
            undefined,
            node,
        );
        chart.current = plot;
        const resize = new ResizeObserver(() => {
            if (node.clientWidth > 0) plot.setSize({ width: node.clientWidth, height: 224 });
        });
        resize.observe(node);
        return () => {
            resize.disconnect();
            chart.current = null;
            plot.destroy();
        };
    }, [fmt, activity.step, curve, long]);
    useEffect(() => {
        chart.current?.setData(data);
    }, [data, fmt, curve]);
    useEffect(() => {
        series.forEach((key, i) =>
            chart.current?.setSeries(i + 1, { show: !hidden.includes(key) }),
        );
    }, [hidden, fmt, activity.step, curve]);
    function toggle(key: Metric) {
        setHidden((prev) =>
            prev.includes(key)
                ? prev.filter((k) => k !== key)
                : prev.length < series.length - 1
                  ? [...prev, key]
                  : prev,
        );
    }
    const selected = cursor !== null && data[0][cursor] !== undefined ? cursor : null;
    return (
        <>
            <div className="pf-metric-tiles" aria-label="Метрики за выбранный период">
                {series.map((key, i) => (
                    <button
                        type="button"
                        key={key}
                        aria-pressed={!hidden.includes(key)}
                        onClick={() => toggle(key)}
                    >
                        <span>
                            <i style={{ background: metrics[key].color }} />
                            {metrics[key].label}
                        </span>
                        <strong>{formatCount(totals[i])}</strong>
                    </button>
                ))}
            </div>
            <div className="pf-market-caption">
                <span>Операции / {interval(activity.step)}</span>
                <span>
                    {label} · {activity.zone}
                </span>
            </div>
            <div className="pf-market-frame">
                <div
                    className="pf-market-canvas"
                    ref={host}
                    role="img"
                    aria-label={'График операций. ' + label + '. Всего ' + totals[0]}
                />
                {selected !== null && (
                    <div className="pf-market-tip">
                        <strong>
                            {fmt.tip.format(data[0][selected] * 1000)} —{' '}
                            {fmt.tip.format((data[0][selected + 1] ?? activity.end) * 1000)}
                        </strong>
                        {series.map(
                            (key, i) =>
                                !hidden.includes(key) && (
                                    <span key={key}>
                                        <i style={{ background: metrics[key].color }} />
                                        {metrics[key].label}
                                        <b>{formatCount(data[i + 1][selected] ?? 0)}</b>
                                    </span>
                                ),
                        )}
                    </div>
                )}
            </div>
            <div className="pf-market-key" aria-label="Линии графика">
                {series.map((key) => (
                    <button
                        type="button"
                        key={key}
                        aria-pressed={!hidden.includes(key)}
                        onClick={() => toggle(key)}
                    >
                        <i style={{ background: metrics[key].color }}>
                            {!hidden.includes(key) && <Check size={10} />}
                        </i>
                        {metrics[key].label}
                    </button>
                ))}
            </div>
        </>
    );
}
