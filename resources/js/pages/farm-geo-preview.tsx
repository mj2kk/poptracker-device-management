import { Pause, Play } from 'lucide-react';
import { useRef, useState } from 'react';
import { base, FarmHttpError, post } from './farm-api';
import type { GeoControl } from './farm-session-log';

export function GeoRunLaunch({ offline, paused, device, proxyReady, control, created, onProblem }: {
    offline: boolean; paused: boolean; device: string; proxyReady: boolean | null;
    control: GeoControl | null | undefined; created: (id: string,message:string) => void; onProblem: (message: string) => void;
}) {
    const [busy,setBusy] = useState(false);
    const pending = useRef(false);
    const intent = useRef<string | null>(null);
    const [ack,setAck] = useState<{previous:string|null; result:GeoControl}|null>(null);
    const [error,setError] = useState('');
    const key = 'farm.geo.run.' + device;

    // Older stream frames can arrive after a successful POST. Prefer its receipt until the stream catches up.
    let current=control;
    if (ack && (!control || (control.run_id===ack.result.run_id && control.revision<ack.result.revision)
        || (control.run_id!==ack.result.run_id && control.run_id===ack.previous))) current=ack.result;
    const running=current?.state==='running';
    const draining=current?.state==='pausing';
    const suspended=current?.state==='paused';
    const mode=running?'pause':suspended?'resume':'continuous';
    const disabled=busy || control===undefined || draining || (!running && (offline || paused || proxyReady===false));
    const label=draining?'Ждём последний ответ':running?'Поставить на паузу':suspended?'Продолжить сбор GEO':'Запустить сбор GEO';
    function clearIntent() {
        intent.current=null;
        try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
    }
    async function toggle() {
        if (pending.current || disabled) return;
        pending.current=true;
        setBusy(true);
        setError('');
        try {
            let result:GeoControl;
            const url=base+'/production/jobs';
            if (mode==='continuous') {
                let saved:string|null=null;
                try { saved=sessionStorage.getItem(key); } catch { /* Use memory when storage is unavailable. */ }
                intent.current??=saved??crypto.randomUUID();
                try { sessionStorage.setItem(key,intent.current); } catch { /* Keep the in-memory ID. */ }
                const reply=await post<{run_id:string;status:string}>(url,{type:'VALIDATE_GEO',mode,device_id:device,request_id:intent.current});
                result={run_id:reply.run_id,state:reply.status,revision:0};
                clearIntent();
            } else {
                if (!current) return;
                result=await post<GeoControl>(url,{type:'VALIDATE_GEO',mode,device_id:device,run_id:current.run_id,revision:current.revision});
            }
            setAck({previous:current?.run_id??null,result});
            created(result.run_id,result.state==='pausing'?'Ждём ответ телефона. Новых партий не будет.'
                :result.state==='paused'?'Сбор на паузе.':result.state==='running'?'Сбор запущен.':'Сессия завершена. Подробности в журнале.');
        } catch (e) {
            if (mode==='continuous' && e instanceof FarmHttpError && [403,404,409,419,422].includes(e.status)) clearIntent();
            const reason=e instanceof Error ? e.message : 'Сервер не подтвердил команду.';
            setError(reason);
            onProblem(reason);
        } finally {
            pending.current=false;
            setBusy(false);
        }
    }
    const reason = draining ? 'Телефон завершает выданную партию. Ответ появится в журнале.'
        : running ? 'Сбор идёт. Можно остановиться после текущей партии.'
        : paused ? 'Очередь Farm приостановлена.' : proxyReady===false ? 'Телефон ещё не подтвердил назначенный прокси.' : '';
    return <section className="pf-geo-preview">
        <p>До 10 авторов без GEO за раз. Следующая партия отправится после ответа.</p>
        <button type="button" className={'pf-btn pf-geo-toggle '+(draining?'is-draining':running?'is-running':'is-stopped')}
            onClick={()=>void toggle()} disabled={disabled} aria-busy={busy}>
            {running || draining ? <Pause size={16} aria-hidden="true"/> : <Play size={16} aria-hidden="true"/>}
            {busy?'Отправляем…':label}
        </button>
        {reason && <p role="status">{reason}</p>}
        {error && <p role="alert" className="pf-detail-reason">{error}</p>}
    </section>;
}
