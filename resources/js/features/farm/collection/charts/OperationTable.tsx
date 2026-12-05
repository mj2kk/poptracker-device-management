import { useEffect, useRef, useState } from 'react';
import { flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import type { ColumnDef, PaginationState } from '@tanstack/react-table';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { base } from '@/features/farm/api/client';
import { CollectionSelect } from './CollectionControls';
import { formatCount, metrics, stamp } from './metrics';
import type { Outcome } from './metrics';

const operations: Record<string, string> = {
    FRESH_AUTHOR_GEO_V1: 'Проверка региона авторов',
    ARCHIVE_COMMENTS_V1: 'Проверка архива комментариев',
    PUBLICATION_LINK_V1: 'Поиск ссылки на публикацию',
    AUTHOR_PUBLICATIONS_V1: 'Страница публикаций автора',
    AUTHOR_PUBLICATIONS_PROBE_V1: 'Поиск публикаций автора',
    WEEK_VIDEO_OBSERVATION_V1: 'Наблюдение за видео',
    STUDIO_SEARCH: 'Поисковый запрос TikTok Studio',
};
const details: Record<string, string> = {
    query: 'Поисковый запрос',
    period: 'Период данных',
    evidence: 'Источник записи',
    snapshot_key: 'ID снимка Studio',
    username: 'Имя автора',
    result: 'Ответ источника',
    error: 'Код ошибки',
    author_id: 'ID автора',
    video_id: 'ID видео',
    kind: 'Тип наблюдения',
    video_ids: 'ID найденных видео',
    authors: 'ID проверенных авторов',
    videos: 'Видео в ответе',
    comments: 'Комментарии в ответе',
    observations: 'Наблюдения',
    run_id: 'ID запуска',
};
type Entry = {
    id: string;
    event_id: string;
    device_id: string | null;
    display_name: string | null;
    started_at: string | null;
    finished_at: string;
    task_id: string | null;
    job_id: string | null;
    operation: string;
    outcome: Outcome;
    details: Record<string, string | number | string[]>;
};
type PageData = {
    rows: Entry[];
    total: number;
    page: number;
    per_page: number;
    anchor: string;
    as_of: number;
};
type Anchor = Pick<PageData, 'anchor' | 'as_of'>;
const columns: ColumnDef<Entry>[] = [
    { id: 'time', header: 'Время, UTC', cell: ({ row }) => stamp(row.original.finished_at) },
    {
        id: 'phone',
        header: 'Телефон',
        cell: ({ row: { original: r } }) => (
            <span title={r.device_id ?? undefined}>
                {r.display_name ?? r.device_id ?? 'Телефон не указан'}
            </span>
        ),
    },
    {
        id: 'operation',
        header: 'Операция и данные',
        cell: ({ row: { original: r } }) => (
            <details>
                <summary>{operations[r.operation] ?? r.operation}</summary>
                <dl>
                    {r.started_at && (
                        <>
                            <dt>Начало, UTC</dt>
                            <dd>{stamp(r.started_at)}</dd>
                        </>
                    )}
                    <dt>ID события</dt>
                    <dd>{r.event_id}</dd>
                    {r.task_id && (
                        <>
                            <dt>ID задания</dt>
                            <dd>{r.task_id}</dd>
                        </>
                    )}
                    {r.job_id && (
                        <>
                            <dt>ID запуска задания</dt>
                            <dd>{r.job_id}</dd>
                        </>
                    )}
                    {Object.entries(r.details).map(([key, value]) => (
                        <div key={key}>
                            <dt>{details[key] ?? key}</dt>
                            <dd>{Array.isArray(value) ? value.join(', ') : value}</dd>
                        </div>
                    ))}
                </dl>
            </details>
        ),
    },
    {
        id: 'result',
        header: 'Результат',
        cell: ({ row: { original: r } }) => (
            <span className="pf-journal-outcome">
                <i style={{ background: metrics[r.outcome].color }} />
                {metrics[r.outcome].label}
            </span>
        ),
    },
];
const sizes = [10, 20, 50, 100].map((n) => ({ label: String(n), value: String(n) }));
// Якорь и as_of фиксируют снимок журнала при переходе между страницами.
export function OperationTable({
    days,
    device,
    revision,
    preferredSize,
    onSizeChange,
}: {
    days: number;
    device: string;
    revision?: string;
    preferredSize: number;
    onSizeChange: (size: number) => void;
}) {
    const [pagination, setPagination] = useState<PaginationState>({
        pageIndex: 0,
        pageSize: preferredSize,
    });
    const [snapshot, setSnapshot] = useState<Anchor | null>(null);
    const [result, setResult] = useState<PageData | null>(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [refresh, setRefresh] = useState(0);
    const lastRevision = useRef(revision);
    useEffect(() => {
        if (revision === undefined) return;
        if (lastRevision.current !== revision && pagination.pageIndex === 0)
            setRefresh((n) => n + 1);
        lastRevision.current = revision;
    }, [revision, pagination.pageIndex]);
    useEffect(() => {
        const controller = new AbortController();
        const params = new URLSearchParams({
            days: String(days),
            page: String(pagination.pageIndex + 1),
            per_page: String(pagination.pageSize),
        });
        if (device !== 'all') params.set('device_id', device);
        if (snapshot) {
            params.set('anchor', snapshot.anchor);
            params.set('as_of', String(snapshot.as_of));
        }
        setLoading(true);
        setError('');
        async function load() {
            try {
                const response = await fetch(base + '/collection/rows?' + params, {
                    headers: { Accept: 'application/json' },
                    cache: 'no-store',
                    signal: controller.signal,
                });
                if (!response.ok) throw new Error(String(response.status));
                const data: PageData = await response.json();
                if (controller.signal.aborted) return;
                setResult(data);
                if (data.page !== pagination.pageIndex + 1)
                    setPagination((p) => ({ ...p, pageIndex: data.page - 1 }));
            } catch {
                if (!controller.signal.aborted) setError('Не удалось загрузить страницу журнала.');
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }
        void load();
        return () => controller.abort();
    }, [device, days, pagination, snapshot, refresh]);
    const table = useReactTable({
        columns,
        data: result?.rows ?? [],
        getRowId: (r) => r.id,
        getCoreRowModel: getCoreRowModel(),
        manualPagination: true,
        autoResetPageIndex: false,
        rowCount: result?.total ?? 0,
        state: { pagination },
        onPaginationChange: (update) => {
            const next = typeof update === 'function' ? update(pagination) : update;
            const sizeChanged = next.pageSize !== pagination.pageSize;
            if (sizeChanged) {
                next.pageIndex = 0;
                onSizeChange(next.pageSize);
            }
            setSnapshot(
                next.pageIndex === 0
                    ? null
                    : (snapshot ??
                          (result ? { anchor: result.anchor, as_of: result.as_of } : null)),
            );
            setPagination(next);
        },
    });
    const pages = Math.max(1, table.getPageCount());
    const current =
        result?.page === pagination.pageIndex + 1 && result.per_page === pagination.pageSize;
    return (
        <div aria-busy={loading}>
            {error && (
                <div role="alert" className="pf-table-error">
                    {error}{' '}
                    <button
                        type="button"
                        className="pf-btn"
                        onClick={() => setRefresh((n) => n + 1)}
                    >
                        Повторить
                    </button>
                </div>
            )}
            {current && Boolean(result?.rows.length) ? (
                <div className="pf-journal-scroll">
                    <table>
                        <thead>
                            {table.getHeaderGroups().map((group) => (
                                <tr key={group.id}>
                                    {group.headers.map((h) => (
                                        <th key={h.id} scope="col">
                                            {flexRender(h.column.columnDef.header, h.getContext())}
                                        </th>
                                    ))}
                                </tr>
                            ))}
                        </thead>
                        <tbody>
                            {table.getRowModel().rows.map((row) => (
                                <tr key={row.id}>
                                    {row.getVisibleCells().map((cell) => (
                                        <td key={cell.id}>
                                            {flexRender(
                                                cell.column.columnDef.cell,
                                                cell.getContext(),
                                            )}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p className="pf-empty" role="status">
                    {loading ? 'Загрузка операций…' : !error ? 'За этот период операций нет.' : ''}
                </p>
            )}
            <nav className="pf-journal-paging" aria-label="Страницы журнала">
                <CollectionSelect
                    label="Строк на странице"
                    value={String(pagination.pageSize)}
                    options={sizes}
                    onChange={(v) => table.setPageSize(Number(v))}
                />
                <span aria-live="polite">
                    {current &&
                        result &&
                        (result.total
                            ? (result.page - 1) * result.per_page +
                              1 +
                              '–' +
                              Math.min(result.page * result.per_page, result.total) +
                              ' из ' +
                              formatCount(result.total)
                            : '0 операций')}
                </span>
                <div className="pf-page-controls">
                    <button
                        type="button"
                        className="pf-btn"
                        aria-label="Первая страница"
                        disabled={loading || !table.getCanPreviousPage()}
                        onClick={() => table.firstPage()}
                    >
                        <ChevronsLeft size={16} />
                    </button>
                    <button
                        type="button"
                        className="pf-btn"
                        aria-label="Предыдущая страница"
                        disabled={loading || !table.getCanPreviousPage()}
                        onClick={() => table.previousPage()}
                    >
                        <ChevronLeft size={16} />
                    </button>
                    <form
                        key={pagination.pageIndex}
                        className="pf-page-jump"
                        onSubmit={(event) => {
                            event.preventDefault();
                            const number = Number(new FormData(event.currentTarget).get('page'));
                            if (
                                number > 0 &&
                                number <= pages &&
                                number !== pagination.pageIndex + 1
                            )
                                table.setPageIndex(number - 1);
                        }}
                    >
                        <label>
                            Стр.{' '}
                            <input
                                aria-label="Номер страницы"
                                title="Введите номер и нажмите Enter"
                                type="number"
                                name="page"
                                min="1"
                                max={pages}
                                required
                                disabled={loading || pages === 1}
                                defaultValue={pagination.pageIndex + 1}
                            />
                        </label>
                        <span>из {pages}</span>
                    </form>
                    <button
                        type="button"
                        className="pf-btn"
                        aria-label="Следующая страница"
                        disabled={loading || !table.getCanNextPage()}
                        onClick={() => table.nextPage()}
                    >
                        <ChevronRight size={16} />
                    </button>
                    <button
                        type="button"
                        className="pf-btn"
                        aria-label="Последняя страница"
                        disabled={loading || !table.getCanNextPage()}
                        onClick={() => table.lastPage()}
                    >
                        <ChevronsRight size={16} />
                    </button>
                </div>
            </nav>
        </div>
    );
}
