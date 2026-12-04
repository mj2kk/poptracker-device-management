export const metrics = {
    total: { label: 'Все операции', color: '#426ed0' },
    ok: { label: 'Выполнено', color: '#218a80' },
    partial: { label: 'Частично', color: '#835eca' },
    empty: { label: 'Без результата', color: '#b68318' },
    duplicate: { label: 'Повторы', color: '#647992' },
    error: { label: 'Ошибки', color: '#cb4669' },
    expired: { label: 'Истёк срок', color: '#c76a30' },
} as const;
export type Metric = keyof typeof metrics;
export type Outcome = Exclude<Metric, 'total'>;
export type Counts = Record<Outcome, number>;
export type Bucket = { time: string; counts: Counts };
export type Minute = { time: number; counts: Counts };
export type Phone = { device_id: string | null; display_name: string | null; n: number };
export const series = Object.keys(metrics) as Metric[];
export const statuses = series.filter((key): key is Outcome => key !== 'total');
export const total = (counts: Counts) => statuses.reduce((n, status) => n + counts[status], 0);
export const valueOf = (counts: Counts, key: Metric) => key === 'total' ? total(counts) : counts[key];
export const formatCount = (n: number) => n.toLocaleString('ru-RU');
const time = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' });
export const clock = (seconds: number) => time.format(new Date(seconds*1000));
export const date = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
export const stamp = (value: string) => date.format(new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z'));
