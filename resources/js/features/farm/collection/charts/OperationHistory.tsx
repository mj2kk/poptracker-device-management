import { useState } from 'react';
import { Popover } from 'radix-ui';
import { Pin } from 'lucide-react';
import { clock, date, formatCount, metrics, statuses, total } from './metrics';
import type { Bucket } from './metrics';

export function OperationHistory({ buckets, days }: { buckets: Bucket[]; days: number }) {
    const [hovered, setHovered] = useState<string | null>(null);
    const [pinned, setPinned] = useState<string | null>(null);
    const peak = Math.max(1, ...buckets.map((b) => total(b.counts)));
    const duration = days === 1 ? 3600 : 21600;
    const label = (seconds: number) =>
        days === 1 ? clock(seconds) : date.format(new Date(seconds * 1000));
    const first = Date.parse(buckets[0].time) / 1000;
    const end = Date.parse(buckets[buckets.length - 1].time) / 1000 + duration;
    const dismiss = () => {
        setHovered(null);
        setPinned(null);
    };
    return (
        <section className="pf-journal pf-history" aria-label="История операций">
            <header>
                <h2>История операций</h2>
                <span>{days === 1 ? 'Завершённые часы' : 'Интервалы по 6 часов'} · UTC</span>
            </header>
            <div className="pf-hist-grid">
                <div className="pf-hist-scale">
                    <span>{peak}</span>
                    <span>0</span>
                </div>
                <div className="pf-hist-bars" role="group" aria-label="Детализация по интервалам">
                    {buckets.map((bucket) => {
                        const start = Date.parse(bucket.time) / 1000;
                        const n = total(bucket.counts);
                        const open = (pinned ?? hovered) === bucket.time;
                        return (
                            <Popover.Root key={bucket.time} open={open}>
                                <Popover.Anchor asChild>
                                    <button
                                        type="button"
                                        className="pf-hist-bin"
                                        aria-expanded={open}
                                        aria-pressed={pinned === bucket.time}
                                        aria-label={label(start) + ' UTC, операций ' + n}
                                        onPointerEnter={(e) => {
                                            if (e.pointerType !== 'touch') setHovered(bucket.time);
                                        }}
                                        onPointerLeave={() => setHovered(null)}
                                        onFocus={() => setHovered(bucket.time)}
                                        onBlur={() => setHovered(null)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Escape') dismiss();
                                        }}
                                        onClick={() => {
                                            setHovered(null);
                                            setPinned(pinned === bucket.time ? null : bucket.time);
                                        }}
                                    >
                                        {statuses.map(
                                            (s) =>
                                                bucket.counts[s] > 0 && (
                                                    <span
                                                        key={s}
                                                        style={{
                                                            height:
                                                                (100 * bucket.counts[s]) / peak +
                                                                '%',
                                                            background: metrics[s].color,
                                                        }}
                                                    />
                                                ),
                                        )}
                                    </button>
                                </Popover.Anchor>
                                <Popover.Portal>
                                    <Popover.Content
                                        className="pf-history-tip"
                                        side="top"
                                        sideOffset={7}
                                        collisionPadding={8}
                                        aria-label="Детали интервала"
                                        onOpenAutoFocus={(e) => e.preventDefault()}
                                        onCloseAutoFocus={(e) => e.preventDefault()}
                                        onEscapeKeyDown={dismiss}
                                        onInteractOutside={(e) => {
                                            if (!(
                                                e.target instanceof Element &&
                                                e.target.closest('.pf-hist-bin')
                                            ))
                                                dismiss();
                                        }}
                                    >
                                        <strong>
                                            {label(start)} – {clock(start + duration)} UTC{' '}
                                            {pinned === bucket.time && <Pin size={12} />}
                                        </strong>
                                        <div className="pf-tip-total">
                                            Всего операций <b>{formatCount(n)}</b>
                                        </div>
                                        {statuses.map((s) => (
                                            <div key={s}>
                                                <i style={{ background: metrics[s].color }} />
                                                {metrics[s].label}
                                                <b>{formatCount(bucket.counts[s])}</b>
                                            </div>
                                        ))}
                                        <Popover.Arrow className="pf-history-arrow" />
                                    </Popover.Content>
                                </Popover.Portal>
                            </Popover.Root>
                        );
                    })}
                </div>
            </div>
            <div className="pf-hist-axis">
                {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                    <span key={f}>{label(first + (end - first) * f)}</span>
                ))}
            </div>
        </section>
    );
}
