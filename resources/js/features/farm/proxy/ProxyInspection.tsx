import {
    AlertTriangleIcon,
    Check,
    CheckCircle2,
    Copy,
    Eye,
    EyeOff,
    LoaderCircle,
    Network,
    RefreshCw,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { FarmHttpError, writeJson } from '@/features/farm/api/client';
import './ProxyInspection.css';

export type AssignedProxy = {
    proxy_id: string;
    host: string;
    port: number;
    username: string;
    has_password: boolean;
    ready: boolean;
};
type Probe =
    { success: true; ip: string; country_code: string } | { success: false; message: string };

export function ProxyInspection({
    proxy,
    url,
    showFields,
    disabled,
    reload,
}: {
    proxy: AssignedProxy | null | undefined;
    url: string;
    showFields: boolean;
    disabled: boolean;
    reload: () => void;
}) {
    const [revealed, setRevealed] = useState<string | null>(null);
    const [result, setResult] = useState<Probe | null>(null);
    const [working, setWorking] = useState('');
    const [copied, setCopied] = useState('');
    const [problem, setProblem] = useState('');
    const active = useRef<AbortController | null>(null);
    const feedback = useRef(0);

    useEffect(() => {
        function hide() {
            if (document.hidden) {
                setRevealed(null);
                if (active.current) {
                    active.current.abort();
                    active.current = null;
                    setWorking('');
                }
            }
        }
        document.addEventListener('visibilitychange', hide);
        return () => {
            document.removeEventListener('visibilitychange', hide);
            active.current?.abort();
            active.current = null;
            window.clearTimeout(feedback.current);
        };
    }, []);

    const locked = !proxy || disabled || !!working;

    async function run(label: string, operation: (signal: AbortSignal) => Promise<void>) {
        if (active.current || !proxy || disabled) return;
        const request = new AbortController();
        active.current = request;
        setWorking(label);
        setProblem('');
        setCopied('');
        const timer = window.setTimeout(() => request.abort(), 25000);
        try {
            await operation(request.signal);
        } catch (e) {
            if (active.current !== request) return;
            if (e instanceof FarmHttpError && e.status === 409) {
                reload();
                return;
            }
            const message = request.signal.aborted
                ? 'Время ожидания истекло.'
                : e instanceof FarmHttpError
                  ? e.message
                  : label === 'check'
                    ? 'Не удалось проверить прокси.'
                    : label === 'reveal'
                      ? 'Не удалось получить пароль.'
                      : 'Не удалось скопировать.';
            if (label === 'check') setResult({ success: false, message });
            else setProblem(message);
        } finally {
            window.clearTimeout(timer);
            if (active.current === request) {
                active.current = null;
                setWorking('');
            }
        }
    }

    async function readPassword(signal: AbortSignal) {
        if (!proxy?.has_password) return '';
        const data = await writeJson<{ password: string }>(
            url + '/reveal',
            'POST',
            { expected_proxy_id: proxy.proxy_id },
            signal,
        );
        signal.throwIfAborted();
        return data.password;
    }

    function copy(label: string, getText: (signal: AbortSignal) => string | Promise<string>) {
        void run(label, async (signal) => {
            const value = getText(signal);
            if (typeof value === 'string') {
                await navigator.clipboard.writeText(value);
            } else if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
                // Safari requires starting the clipboard write within the original click.
                const data = value.then((text) => {
                    signal.throwIfAborted();
                    return new Blob([text], { type: 'text/plain' });
                });
                await navigator.clipboard.write([new ClipboardItem({ 'text/plain': data })]);
            } else {
                const text = await value;
                signal.throwIfAborted();
                await navigator.clipboard.writeText(text);
            }
            if (!signal.aborted) {
                setCopied(label);
                window.clearTimeout(feedback.current);
                feedback.current = window.setTimeout(() => setCopied(''), 1800);
            }
        });
    }

    function copyButton(label: string, getText: (signal: AbortSignal) => string | Promise<string>) {
        return (
            <button
                className="pf-proxy-icon"
                type="button"
                disabled={locked}
                title={'Скопировать ' + label}
                aria-label={'Скопировать ' + label}
                onClick={() => copy(label, getText)}
            >
                {copied === label ? <Check size={15} /> : <Copy size={15} />}
            </button>
        );
    }

    function check() {
        if (!proxy) return;
        setResult(null);
        void run('check', async (signal) => {
            const data = await writeJson<Probe>(
                url + '/check',
                'POST',
                { expected_proxy_id: proxy.proxy_id },
                signal,
            );
            if (!signal.aborted) setResult(data);
        });
    }

    function togglePassword() {
        if (revealed !== null) {
            setRevealed(null);
            return;
        }
        void run('reveal', async (signal) => {
            const password = await readPassword(signal);
            if (!signal.aborted) setRevealed(password);
        });
    }

    return (
        <>
            <div className="pf-proxy-heading">
                <h2>
                    <Network size={17} />
                    Прокси SOCKS5
                </h2>
                <div className="pf-proxy-outcome">
                    {working === 'check' ? (
                        <Alert className="pf-proxy-alert is-pending" role="status">
                            <LoaderCircle className="pf-spin" size={15} />
                            <AlertTitle>Проверяем…</AlertTitle>
                        </Alert>
                    ) : result?.success ? (
                        <Alert className="pf-proxy-alert is-ok" role="status">
                            <CheckCircle2 size={15} />
                            <AlertTitle>{result.ip}</AlertTitle>
                            {copyButton('IP', () => result.ip)}
                            <AlertDescription>
                                <span aria-hidden="true">
                                    {Array.from(result.country_code, (c) =>
                                        String.fromCodePoint(c.charCodeAt(0) + 127397),
                                    ).join('')}
                                </span>{' '}
                                {result.country_code}
                            </AlertDescription>
                            {copyButton('код страны', () => result.country_code)}
                        </Alert>
                    ) : result ? (
                        <Alert className="pf-proxy-alert is-error">
                            <AlertTriangleIcon size={16} />
                            <AlertTitle className="pf-proxy-sr">Ошибка проверки</AlertTitle>
                            <AlertDescription>{result.message}</AlertDescription>
                        </Alert>
                    ) : null}
                    <button
                        className="pf-proxy-icon"
                        type="button"
                        disabled={locked}
                        onClick={check}
                        aria-label="Проверить назначенный прокси"
                        title="Проверить назначенный прокси"
                    >
                        <RefreshCw size={17} />
                    </button>
                </div>
            </div>
            {proxy && showFields && (
                <>
                    <dl className="pf-proxy-values">
                        {(
                            [
                                ['Хост', proxy.host],
                                ['Порт', String(proxy.port)],
                                ['Логин', proxy.username],
                            ] as const
                        ).map(([name, value]) => (
                            <div key={name}>
                                <dt>{name}</dt>
                                <dd>
                                    <span>{value || '—'}</span>
                                    {value && copyButton(name.toLowerCase(), () => value)}
                                </dd>
                            </div>
                        ))}
                        <div>
                            <dt>Пароль</dt>
                            <dd>
                                <span>{proxy.has_password ? (revealed ?? '••••••••') : '—'}</span>
                                {proxy.has_password && (
                                    <>
                                        <button
                                            className="pf-proxy-icon"
                                            type="button"
                                            disabled={locked}
                                            aria-pressed={revealed !== null}
                                            aria-label={
                                                revealed === null
                                                    ? 'Показать пароль'
                                                    : 'Скрыть пароль'
                                            }
                                            title={
                                                revealed === null
                                                    ? 'Показать пароль'
                                                    : 'Скрыть пароль'
                                            }
                                            onClick={togglePassword}
                                        >
                                            {revealed === null ? (
                                                <Eye size={16} />
                                            ) : (
                                                <EyeOff size={16} />
                                            )}
                                        </button>
                                        {copyButton('пароль', readPassword)}
                                    </>
                                )}
                            </dd>
                        </div>
                    </dl>
                    <button
                        type="button"
                        className="pf-btn"
                        disabled={locked}
                        onClick={() =>
                            copy('прокси', async (signal) => {
                                const secret = await readPassword(signal);
                                const auth = proxy.username
                                    ? encodeURIComponent(proxy.username) +
                                      ':' +
                                      encodeURIComponent(secret) +
                                      '@'
                                    : '';
                                return 'socks5h://' + auth + proxy.host + ':' + proxy.port;
                            })
                        }
                    >
                        {copied === 'прокси' ? <Check size={15} /> : <Copy size={15} />}Скопировать
                        прокси
                    </button>
                </>
            )}
            {problem && (
                <Alert className="pf-proxy-alert is-error">
                    <AlertTriangleIcon size={15} />
                    <AlertDescription>{problem}</AlertDescription>
                </Alert>
            )}
            <span className="pf-proxy-sr" role="status">
                {copied && 'Скопировано: ' + copied}
            </span>
        </>
    );
}
