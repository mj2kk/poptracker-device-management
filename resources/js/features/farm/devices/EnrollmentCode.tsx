import { Eye, EyeOff, Smartphone, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { base, post, shortTime } from '@/features/farm/api/client';

type RevealedCode = { code: string; expires_at: string };

// Keep the code outside DOM attributes and browser storage while it is hidden.
export type PendingEnrollment = { device_id: string; display_name: string; expires_at: string };

export function EnrollmentCode({
    device,
    expiresAt,
    sampledAt,
}: {
    device: string;
    expiresAt?: string;
    sampledAt?: string;
}) {
    const [shown, setShown] = useState<(RevealedCode & { snapshot?: string }) | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [, updateClock] = useState(0);
    const generation = useRef(0);
    const snapshot = useRef(sampledAt);
    useEffect(() => {
        snapshot.current = sampledAt;
    }, [sampledAt]);
    useEffect(() => {
        function visibility() {
            if (document.hidden) {
                generation.current++;
                setShown(null);
                setBusy(false);
            }
        }
        document.addEventListener('visibilitychange', visibility);
        return () => {
            generation.current++;
            document.removeEventListener('visibilitychange', visibility);
        };
    }, [device]);

    // A newer roster notices redemption or replacement while the eye is open.
    const invalidated = !!shown && sampledAt !== shown.snapshot && expiresAt !== shown.expires_at;
    useEffect(() => {
        if (invalidated) setShown(null);
    }, [invalidated]);
    const deadline = shown?.expires_at ?? expiresAt;
    const expired = deadline !== undefined && Date.parse(deadline) <= Date.now();
    useEffect(() => {
        if (!deadline) return;
        const timer = window.setTimeout(
            () => {
                setShown(null);
                updateClock((n) => n + 1);
            },
            Math.max(0, Date.parse(deadline) - Date.now()),
        );
        return () => window.clearTimeout(timer);
    }, [deadline]);
    const visible = shown && !expired && !invalidated;
    const initialExpired = sampledAt === undefined && expired;
    async function toggle() {
        if (visible) {
            setShown(null);
            return;
        }
        if (busy || initialExpired) return;
        const request = ++generation.current;
        setError('');
        setBusy(true);
        try {
            const reply = await post<RevealedCode>(
                base + '/devices/' + encodeURIComponent(device) + '/enrollment/reveal',
                {},
            );
            if (generation.current !== request || document.hidden) return;
            if (Date.parse(reply.expires_at) > Date.now())
                setShown({ ...reply, snapshot: snapshot.current });
            else setError('Срок действия кода истёк. Откройте код ещё раз.');
        } catch (e) {
            if (generation.current === request)
                setError(e instanceof Error ? e.message : 'Не удалось открыть код.');
        } finally {
            if (generation.current === request) setBusy(false);
        }
    }
    return (
        <div className="pf-enroll-code">
            <div className="pf-enroll-line">
                <span>Код привязки</span>
                <output aria-label="Код привязки" className="pf-enroll-value">
                    {visible ? shown.code : '•••• •••• •••• ••••'}
                </output>
                <button
                    type="button"
                    className="pf-round-button"
                    aria-label={visible ? 'Скрыть код привязки' : 'Показать код привязки'}
                    aria-pressed={!!visible}
                    disabled={busy || initialExpired}
                    onClick={() => void toggle()}
                >
                    {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
            </div>
            <small>
                {deadline && !expired
                    ? 'Введите в приложении Farm до ' + shortTime(deadline, true) + '.'
                    : initialExpired
                      ? 'Срок действия кода истёк.'
                      : 'Если приложение просит код, откройте его и введите в Farm.'}
            </small>
            {error && <p role="alert">{error}</p>}
        </div>
    );
}

export function PendingEnrollmentDialog({
    entry,
    close,
}: {
    entry: PendingEnrollment;
    close: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const el = dialog.current;
        const opener = document.activeElement;
        el?.showModal();
        return () => {
            el?.close();
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
        };
    }, []);
    return (
        <dialog
            ref={dialog}
            className="pf-workspace pf-enroll-dialog"
            aria-labelledby="pf-enroll-title"
            onCancel={(e) => {
                e.preventDefault();
                close();
            }}
        >
            <header className="pf-device-header">
                <div className="pf-device-glyph">
                    <Smartphone size={23} />
                </div>
                <div>
                    <small>Ожидает привязки</small>
                    <h1 id="pf-enroll-title">{entry.display_name}</h1>
                </div>
                <button
                    type="button"
                    className="pf-round-button"
                    onClick={close}
                    aria-label="Закрыть карточку"
                >
                    <X size={18} />
                </button>
            </header>
            <div className="pf-enroll-body">
                <EnrollmentCode
                    key={entry.expires_at}
                    device={entry.device_id}
                    expiresAt={entry.expires_at}
                />
            </div>
        </dialog>
    );
}
