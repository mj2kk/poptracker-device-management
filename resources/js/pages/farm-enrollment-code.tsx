import { Eye, EyeOff, Smartphone, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { base, post, shortTime } from './farm-api';

type RevealedCode = {code:string; expires_at:string};

// Keep the code outside DOM attributes and browser storage while it is hidden.
export type PendingEnrollment = {device_id:string; display_name:string; expires_at:string};

export function EnrollmentCode({device,expiresAt}:{device:string;expiresAt:string}) {
    const url=base+'/devices/'+encodeURIComponent(device)+'/enrollment/reveal';
    const [shown,setShown]=useState<RevealedCode|null>(null);
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    const generation=useRef(0);
    const expired=Date.parse(expiresAt)<=Date.now();
    const [,updateClock]=useState(0);
    useEffect(()=>{
        function hide() { generation.current++; setShown(null); setBusy(false); }
        function visibility() { if (document.hidden) hide(); }
        hide();
        setError('');
        document.addEventListener('visibilitychange',visibility);
        const timer=window.setTimeout(()=>{hide();updateClock(n=>n+1);},Math.max(0,Date.parse(expiresAt)-Date.now()));
        return ()=>{generation.current++;window.clearTimeout(timer);document.removeEventListener('visibilitychange',visibility);};
    },[url,expiresAt]);
    async function toggle() {
        if (shown) {setShown(null);return;}
        if (busy || expired) return;
        const request=++generation.current;
        setError('');setBusy(true);
        try {
            const reply=await post<RevealedCode>(url,{});
            if (generation.current===request && !document.hidden && Date.parse(reply.expires_at)>Date.now()) setShown(reply);
        } catch (e) {
            if (generation.current===request) setError(e instanceof Error?e.message:'Не удалось открыть код.');
        } finally { if (generation.current===request) setBusy(false); }
    }
    return <div className="pf-enroll-code">
        <div className="pf-enroll-line"><span>Код привязки</span>
            <output aria-label="Код привязки" className="pf-enroll-value">{shown&&!expired?shown.code:'•••• •••• •••• ••••'}</output>
            <button type="button" className="pf-round-button" aria-label={shown?'Скрыть код привязки':'Показать код привязки'}
                aria-pressed={!!shown} disabled={busy||expired} onClick={()=>void toggle()}>
                {shown?<EyeOff size={17}/>:<Eye size={17}/>}
            </button></div>
        <small>{expired?'Срок действия кода истёк.':'Введите в приложении Farm до '+shortTime(expiresAt,true)+'.'}</small>
        {error&&<p role="alert">{error}</p>}
    </div>;
}

export function PendingEnrollmentDialog({entry,close}:{entry:PendingEnrollment;close:()=>void}) {
    const dialog=useRef<HTMLDialogElement>(null);
    useEffect(()=>{
        const el=dialog.current;
        const opener=document.activeElement;
        el?.showModal();
        return ()=>{el?.close();if(opener instanceof HTMLElement && opener.isConnected) opener.focus();};
    },[]);
    return <dialog ref={dialog} className="pf-workspace pf-enroll-dialog" aria-labelledby="pf-enroll-title"
        onCancel={e=>{e.preventDefault();close();}}>
        <header className="pf-device-header"><div className="pf-device-glyph"><Smartphone size={23}/></div>
            <div><small>Ожидает привязки</small><h1 id="pf-enroll-title">{entry.display_name}</h1></div>
            <button type="button" className="pf-round-button" onClick={close} aria-label="Закрыть карточку"><X size={18}/></button>
        </header>
        <div className="pf-enroll-body"><EnrollmentCode key={entry.expires_at} device={entry.device_id} expiresAt={entry.expires_at}/></div>
    </dialog>;
}
