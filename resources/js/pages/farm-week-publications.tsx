import { Check, CircleAlert, Clock3, FileText } from 'lucide-react';
import { shortTime } from './farm-api';
import { publicationUrl } from './farm-publication-link';
import type { Session } from './farm-session-log';

type FollowUpStatus = 'queued'|'leased'|'succeeded'|'failed';
type Outcome = 'collected'|'partial'|'empty'|'unavailable'|'source_unavailable'|'failed';
type Metric = 'playCount'|'diggCount'|'commentCount'|'shareCount'|'collectCount';
const metricLabels:Record<Metric,string> = {playCount:'Просмотры',diggCount:'Отметки «Нравится»',commentCount:'Комментарии',shareCount:'Репосты',collectCount:'Сохранения'};
const outcomeLabels:Record<Outcome,string> = {collected:'собраны',partial:'собраны частично',empty:'список пуст',unavailable:'недоступны',source_unavailable:'источник недоступен',failed:'ошибка'};
type ProfileSource = 'native_ui'|'public_profile'|null;
type Video = {
    video_id:string; url:string; published_at:number;
    metrics_status:FollowUpStatus|null; comments_status:FollowUpStatus|null;
    metrics_outcome:Outcome|null; comments_outcome:Outcome|null;
    metrics_reason:string|null; comments_reason:string|null;
    metrics_values:Partial<Record<Metric,number>>|null; comments_count:number|null;
    metrics_observed_at:string|null; comments_observed_at:string|null;
};
type ProfileCounts = {
    followers:number|null; following:number|null; followers_text:string|null; following_text:string|null;
    observed_at:string; followers_source:ProfileSource; following_source:ProfileSource;
};
const followUpState:Record<FollowUpStatus,string> = {
    queued:'в очереди', leased:'в работе', succeeded:'сохранены', failed:'ошибка',
};
type PageStatus = 'queued'|'leased'|'more'|'complete'|'skipped'|'source_unavailable'|'failed'|'cancelled';
type AuthorPage = {
    seq:number; username:string; status:PageStatus; reason:string|null; videos:Video[]; profile:ProfileCounts|null;
    created_at:string; sent_at:string|null; received_at:string|null; ended_at:string|null;
};
export type WeekPublicationRun = Session & {
    window_start:number; window_end:number; finished_at:string|null; reason:string|null;
    totals:{ authors:number; completed:number; skipped:number; partial:number; links:number; pages:number };
    skip_reasons:{reason:string; count:number}[];
    batches:AuthorPage[];
};

const dateTime = new Intl.DateTimeFormat('ru-RU', {
    timeZone:'UTC', day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit',
});
function utc(seconds:number) {
    const value=new Date(seconds*1000);
    return Number.isFinite(value.getTime()) ? dateTime.format(value) : '—';
}
function ProfileCount({label,raw,exact,source}:{label:string;raw:string|null;exact:number|null;source:ProfileSource}) {
    const number=exact?.toLocaleString('ru-RU');
    return <span>{label} · {raw ?? number ?? '—'}
        {source==='public_profile' && number && (raw ? ' · '+number+' по публичному профилю' : ' · публичный профиль')}
    </span>;
}

function VideoFollowUp({video}:{video:Video}) {
    return <div className="pf-week-follow-up">
        {video.metrics_status && <span>Метрики · {video.metrics_outcome ? outcomeLabels[video.metrics_outcome] : followUpState[video.metrics_status]}
            {video.metrics_observed_at && ' · '+shortTime(video.metrics_observed_at,true)}</span>}
        {video.metrics_values && <span>{(Object.keys(metricLabels) as Metric[]).filter(k=>video.metrics_values?.[k]!==undefined)
            .map(k=>metricLabels[k]+' '+video.metrics_values![k]!.toLocaleString('ru-RU')).join(' · ')}</span>}
        {video.metrics_reason && <span>{video.metrics_reason}</span>}
        {video.comments_status && <span>Комментарии · {video.comments_outcome ? outcomeLabels[video.comments_outcome] : followUpState[video.comments_status]}
            {video.comments_count!=null && ' · записано '+video.comments_count}
            {video.comments_observed_at && ' · '+shortTime(video.comments_observed_at,true)}</span>}
        {video.comments_reason && <span>{video.comments_reason}</span>}
    </div>;
}

function AuthorPageLog({batch}:{batch:AuthorPage}) {
    const stopped = batch.status==='source_unavailable' || batch.status==='failed';
    return <section className="pf-batch-log">
        <h3>@{batch.username}</h3>
        {batch.profile && <div className="pf-week-profile">
            <ProfileCount label="Подписчики" raw={batch.profile.followers_text} exact={batch.profile.followers} source={batch.profile.followers_source}/>
            <ProfileCount label="Подписки" raw={batch.profile.following_text} exact={batch.profile.following} source={batch.profile.following_source}/>
            <span>При посещении в {shortTime(batch.profile.observed_at,true)}</span>
        </div>}
        <ol className="pf-events">
            <li><Check size={15}/><span>Страница профиля в очереди</span><time>{shortTime(batch.created_at,true)}</time></li>
            {batch.sent_at && <li><Check size={15}/><span>Задание выдано телефону</span><time>{shortTime(batch.sent_at,true)}</time></li>}
            {batch.received_at && <li><Check size={15}/><span>Получен ответ телефона</span><time>{shortTime(batch.received_at,true)}</time></li>}
            {batch.status==='more' && <li><Check size={15}/><span>Страница записана. Проверка профиля продолжается.</span><time>{shortTime(batch.ended_at,true)}</time></li>}
            {batch.status==='complete' && <li><Check size={15}/><span>Проверка профиля завершена</span><time>{shortTime(batch.ended_at,true)}</time></li>}
            {batch.status==='skipped' && <li className="is-skipped"><Clock3 size={15}/><span>Автор пропущен{batch.reason && ' · '+batch.reason}</span><time>{shortTime(batch.ended_at,true)}</time></li>}
            {stopped && <li className="is-problem"><CircleAlert size={15}/><span>{batch.reason || 'Сбор остановлен'}</span><time>{shortTime(batch.ended_at,true)}</time></li>}
            {batch.status==='cancelled' && <li><Clock3 size={15}/><span>Задание снято с очереди</span><time>{shortTime(batch.ended_at,true)}</time></li>}
        </ol>
        {batch.videos.length>0 && <ul className="pf-week-videos" aria-label={'Записанные видео @'+batch.username}>
            {batch.videos.map(video=>{
                const url=publicationUrl(video.url,batch.username);
                return <li key={video.video_id}>{url
                    ? <a href={url} target="_blank" rel="noopener noreferrer">Ролик {video.video_id}</a>
                    : <span>Ролик {video.video_id}</span>}
                    {' · '}{utc(video.published_at)} UTC
                    {(video.metrics_status || video.comments_status) && <VideoFollowUp video={video}/>}
                </li>;
            })}
        </ul>}
    </section>;
}

export function WeekPublicationLog({run,stateLabel,before,page}:{
    run:WeekPublicationRun; stateLabel:string; before:number|null; page:(id:string,n:number|null)=>void;
}) {
    const terminal=!['running','pausing'].includes(run.status);
    const first=run.batches[0]?.seq ?? 0;
    return <section className="pf-session-detail">
        <div className="pf-session-meta"><strong>Видео авторов за 7 дней</strong><span>{stateLabel}</span></div>
        <section className={terminal?'pf-session-report':'pf-week-progress'}>
            {terminal && <h3><FileText size={16}/>Отчёт по сессии</h3>}
            <p>Период публикаций · {utc(run.window_start)} — {utc(run.window_end)} UTC</p>
            {terminal && run.reason && <p>{run.reason}</p>}
            <dl className="pf-device-properties pf-week-counts">
                <div><dt>Сохранено видео</dt><dd>{run.totals.links}</dd></div>
                <div><dt>Проверено авторов полностью</dt><dd>{run.totals.completed}</dd></div>
                <div><dt>Пропущено авторов</dt><dd>{run.totals.skipped}</dd></div>
                {run.totals.partial>0 && <div><dt>Из пропущенных со ссылками</dt><dd>{run.totals.partial}</dd></div>}
            </dl>
            {terminal && run.skip_reasons.length>0 && <details className="pf-batch-result" open>
                <summary>Причины пропуска авторов</summary>
                <ul>{run.skip_reasons.map(({reason,count})=><li key={reason}>{reason} · {count}</li>)}</ul>
            </details>}
        </section>
        <div className="pf-batch-pages">
            {first>1 && <button type="button" className="pf-more" onClick={()=>page(run.id,first)}>Предыдущие страницы</button>}
            {before!==null && <button type="button" className="pf-more" onClick={()=>page(run.id,null)}>К последним страницам</button>}
        </div>
        {run.batches.map(batch=><AuthorPageLog key={batch.seq} batch={batch}/>)}
    </section>;
}
