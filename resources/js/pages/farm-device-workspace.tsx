import { ClipboardList, Network, Smartphone, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, base, shortTime } from './farm-api';
import type { Device } from './farm-api';
import { EnrollmentCode } from './farm-enrollment-code';
import { DeviceProxyForm } from './farm-device-proxy';
import { isPublicationClaimError, RunLaunch } from './farm-geo-preview';
import { ServerCommands } from './farm-production';
import type { ProductionSnapshot } from './farm-production';
import { SessionLog, useSessionStream } from './farm-session-log';
import { TechnicalTask } from './farm-technical-task';

const statuses: Record<string,string>={online:'Онлайн',offline:'Офлайн',registered:'Зарегистрирован',revoked:'Доступ отозван'};
export function DeviceWorkspace({ device, onlineData, canDevelop, production, enrollmentExpiresAt, sampledAt, close, refresh }: {
    device: Device; onlineData: boolean; canDevelop: boolean; production: ProductionSnapshot|null;
    enrollmentExpiresAt?:string; sampledAt:string; close:()=>void; refresh:()=>Promise<void>;
}) {
    const dialog=useRef<HTMLDialogElement>(null);
    const title=useRef<HTMLHeadingElement>(null);
    const [view,setView]=useState<'device'|'jobs'>('device');
    const [selected,setSelected]=useState('');
    const [before,setBefore]=useState<number|null>(null);
    function select(id:string) { setBefore(null); setSelected(id); }
    const [notice,setNotice]=useState('');
    const [launchIssue,setLaunchIssue]=useState<{message:string;at:string}|null>(null);
    function reportIssue(message:string) { setLaunchIssue({message,at:new Date().toISOString()}); }
    const [serverData,setServerData]=useState<ProductionSnapshot|null>(null);
    const [serverError,setServerError]=useState('');
    const [version,setVersion]=useState(0);
    const {snapshot,connection}=useSessionStream(device.device_id,selected,before);
    const publicationReady=snapshot?.week_publication_capability_ready;
    const legacyRun=snapshot?.publication_control;
    const legacyActive=legacyRun?.state==='running' || legacyRun?.state==='pausing';
    useEffect(()=>{
        if (publicationReady) setLaunchIssue(previous=>previous && isPublicationClaimError(previous.message) ? null : previous);
    },[publicationReady]);
    const unavailable=!onlineData || device.status==='revoked';
    useEffect(()=>{
        const el=dialog.current;
        const opener=document.activeElement;
        el?.showModal(); title.current?.focus();
        return ()=>{ el?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus({preventScroll:true}); };
    },[]);
    useEffect(()=>{
        if (production || view!=='jobs') return;
        const ctl=new AbortController();
        api<ProductionSnapshot>(base+'/production',{signal:ctl.signal}).then(d=>{
            if (!ctl.signal.aborted) { setServerData(d); setServerError(''); }
        }).catch(e=>{ if (!ctl.signal.aborted) setServerError(e.message); });
        return ()=>ctl.abort();
    },[production,view,version]);
    function created(id:string,message='Задание принято сервером.') { setLaunchIssue(null); select(id); setNotice(message); }
    return <dialog ref={dialog} className="pf-workspace" aria-labelledby="pf-device-title"
        onCancel={e=>{e.preventDefault();close();}}>
        <header className="pf-device-header"><div className="pf-device-glyph"><Smartphone size={23}/></div><div>
            <small>Управление устройствами</small><h1 id="pf-device-title" ref={title} tabIndex={-1}>{device.display_name}</h1></div>
            <button type="button" className="pf-round-button" aria-label="Закрыть карточку" onClick={close}><X size={18}/></button>
        </header>
        <div className="pf-workspace-grid"><div className="pf-workspace-main">
        <div className="pf-device-tabs" role="group" aria-label="Раздел карточки">
            <button type="button" aria-pressed={view==='device'} onClick={()=>setView('device')}><Smartphone size={16}/>Устройство</button>
            <button type="button" aria-pressed={view==='jobs'} onClick={()=>setView('jobs')}><ClipboardList size={16}/>Задания</button>
        </div>
        {notice && <p role="status" className="pf-workspace-notice">{notice}</p>}
        {view==='device' ? <>
            <div className="pf-device-section-head"><h2>Устройство и сборка</h2>
                <button className="pf-btn pf-primary" type="button" onClick={()=>setView('jobs')}>Создать задание</button></div>
            <dl className="pf-device-properties">{[
                ['Состояние',onlineData ? statuses[device.status]??device.status : 'Нет свежих данных'],
                ['Модель',[device.manufacturer,device.model].filter(Boolean).join(' ') || device.display_name],
                ['Система','Android '+device.android_version],['Сборка агента','Farm '+device.agent_version],
                ['Последняя связь',shortTime(device.last_seen_at,true)],['Заряд',device.battery_percent===null?'—':device.battery_percent+'%'],
                ['ID устройства',device.device_id],
                ['Привязка Farm',device.status==='revoked'?'Доступ отозван':enrollmentExpiresAt?'Ожидает повторной привязки':device.status==='online'&&onlineData?'Приложение на связи':'Зарегистрирован на сервере'],
            ].map(([key,val])=><div key={key}><dt>{key}</dt><dd>{val}</dd></div>)}</dl>
            {canDevelop && device.status!=='revoked' && <section className="pf-workspace-block">
                <h2>Повторная привязка Farm</h2>
                <EnrollmentCode key={device.device_id} device={device.device_id} expiresAt={enrollmentExpiresAt} sampledAt={sampledAt}/>
            </section>}
            <section className="pf-workspace-block"><h2><Network size={17}/>Прокси SOCKS5</h2>
                <DeviceProxyForm device={device} completed={setNotice}/></section>
        </> : <>
            <section className="pf-workspace-block pf-geo-block"><h2>Сбор региона авторов</h2>
                <RunLaunch type="VALIDATE_GEO" control={snapshot?.geo_control} paused={!!(production??serverData)?.status.paused} offline={unavailable || device.status!=='online'} device={device.device_id}
                    proxyReady={snapshot?.proxy_ready??null} created={created} onProblem={reportIssue}/></section>
            <section className="pf-workspace-block pf-geo-block"><h2>Видео авторов ZA за 7 дней</h2>
                {legacyActive ? <>
                    <p>Сейчас идёт сбор первого ролика каждого автора. Поставьте его на паузу, чтобы запустить недельный сбор.</p>
                    <RunLaunch key="old-collection" type="PUBLICATION_LINK_V1" control={legacyRun} paused={false} proxyReady={null}
                        device={device.device_id} offline={unavailable} created={created} onProblem={reportIssue}/>
                </> : <RunLaunch key="weekly-collection" type="AUTHOR_PUBLICATIONS_V1" control={snapshot?.week_publication_control} capabilityReady={publicationReady}
                    paused={!!(production??serverData)?.status.paused} proxyReady={snapshot?.proxy_ready??null}
                    device={device.device_id} offline={unavailable || device.status!=='online'}
                    created={created} onProblem={reportIssue}/>}</section>
            {canDevelop && <details className="pf-workspace-block"><summary>Техническое задание</summary>
                <TechnicalTask device={device} created={created} onProblem={reportIssue}/></details>}
            <details className="pf-workspace-block"><summary>Серверные команды</summary>
                <p className="pf-server-note">Выполняются в очереди Farm. Запуски из этой карточки появятся в её журнале.</p>
                {serverError && <p role="alert">{serverError}</p>}
                <ServerCommands data={production??serverData} device={device} live={!unavailable}
                    refresh={async()=>{await refresh();setVersion(v=>v+1);}}
                    onProblem={reportIssue} onQueued={(message,id)=>{setLaunchIssue(null);select(id??'');setNotice(message);}}/></details>
        </>}
        </div><SessionLog before={before} page={(id,cursor)=>{setSelected(id);setBefore(cursor);}} launchIssue={launchIssue} selected={selected} select={id=>{select(id);setLaunchIssue(null);}} snapshot={snapshot} connection={connection}/>
        </div>
    </dialog>;
}
