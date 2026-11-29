import { Link2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { base, FarmHttpError, post } from './farm-api';

const usernamePattern = /^[A-Za-z0-9._]{0,23}[A-Za-z0-9_]$/;

export function publicationUrl(value: unknown, username: unknown): string | null {
    if (typeof value !== 'string' || typeof username !== 'string' || !usernamePattern.test(username)) return null;
    const canonical = /^https:\/\/www\.tiktok\.com\/@([A-Za-z0-9._]{0,23}[A-Za-z0-9_])\/video\/([1-9][0-9]{5,24})$/.exec(value);
    if (canonical && canonical[1].toLowerCase() === username.toLowerCase()) return value;
    const short = /^https:\/\/(?:(?:vm|vt)\.tiktok\.com\/|(?:www\.|m\.)?tiktok\.com\/t\/)[A-Za-z0-9_-]{4,64}\/?$/;
    return short.test(value) ? value : null;
}

export function PublicationLinkForm({ device, offline, created, onProblem }: {
    device: string;
    offline: boolean;
    created: (id: string, message: string) => void;
    onProblem: (message: string) => void;
}) {
    const [input, setInput] = useState('');
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const intent = useRef<{username: string; id: string} | null>(null);
    const username = input.trim().replace(/^@/, '');
    const valid = usernamePattern.test(username);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (pending.current || offline || !valid) return;
        pending.current = true;
        setBusy(true);
        const key = 'farm.publication-link.' + device + '.' + username;
        function clearIntent() {
            intent.current = null;
            try { sessionStorage.removeItem(key); } catch { /* Optional storage. */ }
        }
        try {
            if (intent.current?.username !== username) {
                let saved: string | null = null;
                try { saved = sessionStorage.getItem(key); } catch { /* Optional across reloads. */ }
                intent.current = { username, id: saved || crypto.randomUUID() };
            }
            try { sessionStorage.setItem(key, intent.current.id); } catch { /* The ID is also held in memory. */ }
            const receipt = await post<{task_id: string}>(base + '/production/jobs', {
                type: 'PUBLICATION_LINK_V1', device_id: device, username, request_id: intent.current.id,
            });
            if (!receipt.task_id) throw new Error('Сервер не подтвердил запуск задания.');
            clearIntent();
            created(receipt.task_id, 'Задание для @' + username + ' принято в очередь.');
        } catch (error) {
            if (error instanceof FarmHttpError && [403, 404, 409, 419, 422].includes(error.status)) clearIntent();
            onProblem(error instanceof Error ? error.message : 'Сервер не подтвердил запуск задания.');
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }

    return <form className="pf-technical" onSubmit={submit}>
        <label>Ник автора в TikTok
            <input type="text" value={input} placeholder="@username" maxLength={25}
                autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy}
                onChange={event => setInput(event.target.value)}/>
        </label>
        {input.trim() && !valid && <small>Введите до 24 латинских букв, цифр, точек или подчёркиваний. Последним символом может быть буква, цифра или подчёркивание.</small>}
        <footer><button className="pf-btn pf-primary" disabled={offline || busy || !valid}>
            <Link2 size={16}/>{busy ? 'Отправляем…' : 'Получить ссылку на первый ролик'}
        </button></footer>
        {offline && <p>Для запуска телефон должен быть онлайн.</p>}
    </form>;
}
