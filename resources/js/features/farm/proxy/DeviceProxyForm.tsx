import { LoaderCircle, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, base, FarmHttpError, writeJson } from '@/features/farm/api/client';
import type { Device } from '@/features/farm/api/client';

import { ProxyInspection, type AssignedProxy as Assignment } from './ProxyInspection';

export function DeviceProxyForm({
    device,
    completed,
}: {
    device: Device;
    completed: (message: string) => void;
}) {
    const pending = useRef(false);
    const [assignment, setAssignment] = useState<Assignment | null>();
    const [revision, setRevision] = useState(0);
    const [host, setHost] = useState('');
    const [port, setPort] = useState('1080');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState(false);
    const [confirmClear, setConfirmClear] = useState(false);
    const [error, setError] = useState('');
    const [needsReload, setNeedsReload] = useState(false);
    const url = base + '/devices/' + encodeURIComponent(device.device_id) + '/proxy';

    useEffect(() => {
        const controller = new AbortController();
        let active = true;
        const timer = window.setTimeout(() => controller.abort(), 16000);
        setAssignment(undefined);
        setEditing(false);
        setError('');
        setNeedsReload(false);
        setConfirmClear(false);
        setPassword('');
        api<{ proxy: Assignment | null }>(url, { signal: controller.signal })
            .then(({ proxy }) => {
                if (!active) return;
                setAssignment(proxy);
                setHost(proxy?.host ?? '');
                setPort(String(proxy?.port ?? 1080));
                setUsername(proxy?.username ?? '');
            })
            .catch((e: Error) => {
                if (active) {
                    setError(
                        controller.signal.aborted
                            ? 'Не удалось загрузить настройки вовремя.'
                            : e.message,
                    );
                    setNeedsReload(true);
                }
            })
            .finally(() => window.clearTimeout(timer));
        return () => {
            active = false;
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [url, revision]);

    const keepPassword =
        !!assignment &&
        !!username &&
        username === assignment.username &&
        host.trim().toLowerCase() === assignment.host.toLowerCase() &&
        Number(port) === assignment.port;

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (
            pending.current ||
            assignment === undefined ||
            needsReload ||
            (assignment && !editing && !confirmClear)
        )
            return;
        pending.current = true;
        setBusy(true);
        setError('');
        const request = new AbortController();
        const timer = window.setTimeout(() => request.abort(), 20000);
        try {
            const version = { expected_proxy_id: assignment?.proxy_id ?? null };
            if (confirmClear) {
                await writeJson(url, 'DELETE', version, request.signal);
                setRevision((v) => v + 1);
                completed('Прокси удалён с устройства «' + device.display_name + '».');
            } else {
                await writeJson(
                    url,
                    'PUT',
                    {
                        ...version,
                        host: host.trim(),
                        port: Number(port),
                        username,
                        password: keepPassword && password === '' ? null : password,
                    },
                    request.signal,
                );
                setRevision((v) => v + 1);
                completed('Прокси сохранён для устройства «' + device.display_name + '».');
            }
        } catch (e) {
            if (e instanceof FarmHttpError && e.status === 422) {
                setError(
                    'Проверьте адрес, порт и реквизиты прокси. Логин и пароль могут содержать до 255 печатных символов ASCII.',
                );
            } else {
                setError(
                    e instanceof FarmHttpError
                        ? e.message
                        : 'Связь прервалась. Проверьте текущее назначение.',
                );
                setNeedsReload(
                    !(e instanceof FarmHttpError) || e.status === 409 || e.status >= 500,
                );
            }
        } finally {
            window.clearTimeout(timer);
            pending.current = false;
            setBusy(false);
        }
    }

    return (
        <section className="pf-workspace-block pf-proxy-form" aria-label="Настройки SOCKS5">
            <ProxyInspection
                key={String(revision) + ':' + (assignment?.proxy_id ?? '') + ':' + editing}
                proxy={assignment}
                url={url}
                showFields={!editing && !confirmClear}
                disabled={busy || needsReload || confirmClear}
                reload={() => setRevision((v) => v + 1)}
            />
            {assignment === undefined && !error && <p role="status">Загружаем настройки…</p>}
            {assignment !== undefined && (
                <form onSubmit={submit}>
                    <p className="pf-proxy-status">
                        {!assignment
                            ? 'Прокси не назначен'
                            : assignment.ready
                              ? 'Подтверждён телефоном'
                              : 'Нет свежего подтверждения от телефона'}
                    </p>
                    {confirmClear ? (
                        <p>
                            Снять назначение {assignment?.host}:{assignment?.port} с этого телефона?
                        </p>
                    ) : (
                        (!assignment || editing) && (
                            <fieldset disabled={busy || needsReload} className="pf-proxy-fields">
                                <label>
                                    Хост
                                    <input
                                        required
                                        maxLength={253}
                                        autoComplete="off"
                                        autoCapitalize="none"
                                        spellCheck={false}
                                        placeholder="proxy.example.com"
                                        value={host}
                                        onChange={(e) => setHost(e.target.value)}
                                    />
                                </label>
                                <label>
                                    Порт
                                    <input
                                        type="number"
                                        inputMode="numeric"
                                        required
                                        min={1}
                                        max={65535}
                                        step={1}
                                        value={port}
                                        onChange={(e) => setPort(e.target.value)}
                                    />
                                </label>
                                <label className="pf-proxy-wide">
                                    Логин
                                    <input
                                        maxLength={255}
                                        required={password.length > 0}
                                        autoComplete="off"
                                        autoCapitalize="none"
                                        spellCheck={false}
                                        placeholder="Для прокси с авторизацией"
                                        value={username}
                                        onChange={(e) => setUsername(e.target.value)}
                                    />
                                </label>
                                <label className="pf-proxy-wide">
                                    Пароль
                                    <input
                                        type="password"
                                        autoComplete="new-password"
                                        maxLength={255}
                                        placeholder={
                                            keepPassword
                                                ? 'Оставить текущий пароль'
                                                : 'Пароль прокси'
                                        }
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                    />
                                </label>
                                {assignment?.username && username && !keepPassword && (
                                    <p className="pf-proxy-wide">
                                        Для нового подключения введите пароль, если он нужен.
                                    </p>
                                )}
                            </fieldset>
                        )
                    )}
                    {!needsReload && (
                        <footer>
                            {assignment && !confirmClear && (
                                <button
                                    type="button"
                                    className="pf-btn pf-proxy-remove"
                                    disabled={busy}
                                    onClick={() => {
                                        setConfirmClear(true);
                                        setPassword('');
                                        setError('');
                                    }}
                                >
                                    <Trash2 size={15} />
                                    Удалить прокси
                                </button>
                            )}
                            {confirmClear && (
                                <button
                                    type="button"
                                    className="pf-btn"
                                    disabled={busy}
                                    onClick={() => setConfirmClear(false)}
                                >
                                    Отмена
                                </button>
                            )}
                            {assignment && !confirmClear && !editing ? (
                                <button
                                    type="button"
                                    className="pf-btn"
                                    onClick={() => setEditing(true)}
                                >
                                    Изменить
                                </button>
                            ) : (
                                <>
                                    {assignment && editing && !confirmClear && (
                                        <button
                                            type="button"
                                            className="pf-btn"
                                            disabled={busy}
                                            onClick={() => {
                                                setHost(assignment.host);
                                                setPort(String(assignment.port));
                                                setUsername(assignment.username);
                                                setPassword('');
                                                setEditing(false);
                                                setError('');
                                            }}
                                        >
                                            Отмена
                                        </button>
                                    )}
                                    <button
                                        type="submit"
                                        className={
                                            'pf-btn ' +
                                            (confirmClear ? 'pf-proxy-danger' : 'pf-primary')
                                        }
                                        disabled={busy}
                                    >
                                        {busy && <LoaderCircle size={16} className="pf-spin" />}
                                        {confirmClear ? 'Подтвердить удаление' : 'Сохранить'}
                                    </button>
                                </>
                            )}
                        </footer>
                    )}
                </form>
            )}
            {error && (
                <p className="pf-error-text" role="alert">
                    {error}
                </p>
            )}
            {needsReload && (
                <button type="button" className="pf-btn" onClick={() => setRevision((v) => v + 1)}>
                    Загрузить настройки
                </button>
            )}
        </section>
    );
}
