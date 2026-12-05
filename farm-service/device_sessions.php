<?php
declare(strict_types=1);

require_once __DIR__.'/production.php';
require_once __DIR__.'/geo_run_state.php';
require_once __DIR__.'/background_publications.php';

// The same device predicate is applied to history and direct session lookups.
function deviceSessionList(PDO $db, string $device, bool $technical, ?string $id): array
{
    $visible = $technical ? '' : " AND t.type IN ('FRESH_AUTHOR_GEO_V1','ARCHIVE_COMMENTS_V1','PUBLICATION_LINK_V1')";
    $byTask = $id === null ? '' : ' AND t.task_id=?';
    $byJob = $id === null ? '' : ' AND j.id=?';
    $byRun = $id === null ? '' : ' AND r.id=?';
    $params = $id === null ? [$device] : [$device,$id];
    return query($db, "(SELECT t.task_id AS id,CAST(t.type AS CHAR CHARACTER SET ascii) AS type,'phone' AS source,t.created_at,
        CAST(CASE WHEN t.type IN ('FRESH_AUTHOR_GEO_V1','PUBLICATION_LINK_V1') AND t.status='queued' AND t.created_at<UTC_TIMESTAMP()-INTERVAL 2 MINUTE THEN 'expired'
             WHEN t.status='leased' AND COALESCE(a.deliver_until,a.lease_expires_at)<=UTC_TIMESTAMP() THEN 'expired'
             ELSE t.status END AS CHAR CHARACTER SET ascii) AS status
        FROM device_tasks t LEFT JOIN device_task_attempts a ON a.task_id=t.task_id AND a.attempt_no=1
        WHERE t.device_id=? AND NOT EXISTS (SELECT 1 FROM geo_run_batches child WHERE child.task_id=t.task_id)
          AND NOT EXISTS (SELECT 1 FROM publication_run_items child WHERE child.task_id=t.task_id)
          AND t.type<>'WEEK_VIDEO_OBSERVATION_V1' AND NOT EXISTS (SELECT 1 FROM week_publication_pages child WHERE child.task_id=t.task_id) $visible $byTask ORDER BY t.created_at DESC,t.task_id DESC LIMIT 30)
        UNION ALL
        (SELECT j.id,CAST(j.type AS CHAR CHARACTER SET ascii),'server',j.created_at,CAST(j.status AS CHAR CHARACTER SET ascii) FROM device_job_origins o
        JOIN production_jobs j ON j.id=o.job_id WHERE o.device_id=? $byJob
        ORDER BY j.created_at DESC,j.id DESC LIMIT 30)
        UNION ALL
        (SELECT r.id,CAST('GEO_RUN' AS CHAR CHARACTER SET ascii),'phone',r.created_at,CAST(".GEO_RUN_STATE_SQL." AS CHAR CHARACTER SET ascii)
         FROM geo_runs r LEFT JOIN geo_run_control c ON c.run_id=r.id WHERE r.device_id=? $byRun ORDER BY r.created_at DESC,r.id DESC LIMIT 30)
        UNION ALL
        (SELECT r.id,CAST('PUBLICATION_RUN' AS CHAR CHARACTER SET ascii),'phone',r.created_at,CAST(r.status AS CHAR CHARACTER SET ascii)
         FROM publication_runs r WHERE r.device_id=? $byRun ORDER BY r.created_at DESC,r.id DESC LIMIT 30)
        UNION ALL
        (SELECT r.id,CAST('WEEK_PUBLICATION_RUN' AS CHAR CHARACTER SET ascii),'phone',r.created_at,CAST(r.status AS CHAR CHARACTER SET ascii)
         FROM week_publication_runs r WHERE r.device_id=? $byRun ORDER BY r.created_at DESC,r.id DESC LIMIT 30)
        ORDER BY created_at DESC,id DESC LIMIT 30", [...$params,...$params,...$params,...$params,...$params])->fetchAll();
}

function geoRunDetail(PDO $db, array $session, ?int $before): array
{
    $id=$session['id'];
    $meta=query($db,'SELECT finished_at,reason FROM geo_runs WHERE id=?',[$id])->fetch();
    $totals=query($db,'SELECT COUNT(*) AS batches,COALESCE(SUM(IF(known_count IS NULL,0,target_count)),0) AS answered,
        COALESCE(SUM(known_count),0) AS known FROM geo_run_batches WHERE run_id=?',[$id])->fetch();
    $filter=$before===null ? '' : ' AND b.seq<?';
    $batches=query($db,"SELECT b.seq,b.target_count,b.created_at,COALESCE(b.sent_at,a.leased_at) AS sent_at,
        COALESCE(b.ended_at,IF(t.status='cancelled',t.updated_at,NULL)) AS ended_at,t.status AS task_status,b.error,b.known_count,b.observations,b.members_json FROM geo_run_batches b
        LEFT JOIN device_tasks t ON t.task_id=b.task_id
        LEFT JOIN device_task_attempts a ON a.task_id=b.task_id AND a.attempt_no=1
        WHERE b.run_id=? $filter ORDER BY b.seq DESC LIMIT 10",$before===null?[$id]:[$id,$before])->fetchAll();
    foreach ($batches as &$batch) {
        $names=json_decode($batch['members_json'],true,8,JSON_THROW_ON_ERROR);
        $batch['control_count']=count($names)-(int)$batch['target_count'];
        unset($batch['members_json']);
        $observations=json_decode($batch['observations']??'null',true);
        if (is_array($observations)) {
            foreach ($observations as &$o) { $o['username']=$names[$o['uid']]??null; }
            unset($o);
        }
        $batch['observations']=$observations;
        $batch['seq']=(int)$batch['seq'];
        $batch['target_count']=(int)$batch['target_count'];
    }
    unset($batch);
    return $session+$meta+['totals'=>array_map('intval',$totals),'batches'=>array_reverse($batches)];
}

function currentPublicationControl(PDO $db,string $device): ?array
{
    $row=query($db,'SELECT id AS run_id,status AS state,revision FROM publication_runs WHERE device_id=?
        ORDER BY created_at DESC,id DESC LIMIT 1',[$device])->fetch();
    if (!$row) { return null; }
    $row['revision']=(int)$row['revision'];
    return $row;
}

function publicationRunDetail(PDO $db,array $session,?int $before): array
{
    $id=$session['id'];
    $meta=query($db,'SELECT finished_at,stop_reason AS reason FROM publication_runs WHERE id=?',[$id])->fetch();

    // The phone receipt commits before the timer records it in the run journal.
    $totals=query($db,"SELECT COUNT(DISTINCT i.author_id) AS authors,
        COUNT(CASE WHEN i.received_at IS NOT NULL OR a.result_digest IS NOT NULL THEN 1 END) AS answered,
        COUNT(CASE WHEN i.url IS NOT NULL OR (a.status='succeeded' AND a.result_digest IS NOT NULL) THEN 1 END) AS links
        FROM publication_run_items i LEFT JOIN device_task_attempts a
        ON i.status='queued' AND a.task_id=i.task_id AND a.attempt_no=1 WHERE i.run_id=?",[$id])->fetch();
    $filter=$before===null ? '' : ' AND i.ordinal<?';
    $batches=query($db,"SELECT i.ordinal AS seq,i.username,i.created_at,COALESCE(i.sent_at,a.leased_at) AS sent_at,
        COALESCE(i.received_at,IF(a.result_digest IS NOT NULL,a.completed_at,NULL)) AS received_at,
        COALESCE(i.finished_at,IF(t.status IN ('succeeded','failed','cancelled'),t.updated_at,NULL)) AS ended_at,
        CASE WHEN a.error_code='LEASE_EXPIRED' THEN 'expired'
             WHEN t.status='leased' AND COALESCE(a.deliver_until,a.lease_expires_at)<=UTC_TIMESTAMP() THEN 'expired'
             WHEN t.status='queued' AND t.created_at<UTC_TIMESTAMP()-INTERVAL 2 MINUTE THEN 'expired'
             WHEN i.status='queued' THEN COALESCE(t.status,i.status) ELSE i.status END AS task_status,
        COALESCE(i.reason,a.error_message,a.error_code) AS error,
        COALESCE(i.url,CASE WHEN a.status='succeeded' AND a.result_digest IS NOT NULL
            THEN CAST(a.result_json->>'$.url' AS CHAR CHARACTER SET ascii) END) AS url
        FROM publication_run_items i LEFT JOIN device_tasks t ON t.task_id=i.task_id
        LEFT JOIN device_task_attempts a ON a.task_id=i.task_id AND a.attempt_no=1
        WHERE i.run_id=? $filter ORDER BY i.ordinal DESC LIMIT 10",$before===null?[$id]:[$id,$before])->fetchAll();
    foreach ($batches as &$batch) {
        $batch['seq']=(int)$batch['seq'];
        if ($batch['task_status']==='expired' && ($batch['error']===null || $batch['error']==='LEASE_EXPIRED')) {
            $batch['error']=$batch['sent_at'] ? 'Время ожидания ответа телефона истекло.' : 'Телефон не забрал задание за две минуты.';
        }
    }
    unset($batch);
    return $session+$meta+['totals'=>array_map('intval',$totals),'batches'=>array_reverse($batches)];
}

function currentWeekControl(PDO $db,string $device): ?array
{
    $r=query($db,'SELECT id AS run_id,status AS state,revision FROM week_publication_runs WHERE device_id=?
        ORDER BY created_at DESC,id DESC LIMIT 1',[$device])->fetch();
    if (!$r) { return null; }
    $r['revision']=(int)$r['revision'];
    return $r;
}

// Both sources use o.run_id and o.video_id; outcomes come from the same immutable observation tasks.
const WEEK_VIDEO_WORK_FIELDS = "m.status AS metrics_status,c.status AS comments_status,c.comment_attempt AS comments_attempt,c.origin_run_id AS comments_origin_run_id,
                mo.disposition AS metrics_outcome,mo.reason AS metrics_reason,mo.evidence AS metrics_values,mo.observed_at AS metrics_observed_at,
                co.disposition AS comments_outcome,co.reason AS comments_reason,JSON_LENGTH(co.evidence) AS comments_count,co.observed_at AS comments_observed_at";
const WEEK_VIDEO_WORK_JOINS = "JOIN week_publication_runs report_scope ON report_scope.id=o.run_id
            LEFT JOIN week_video_work m ON m.video_id=v.video_id AND m.kind='metrics' AND m.origin_run_id IN
                (SELECT peer.id FROM week_publication_runs peer WHERE peer.sweep_id=report_scope.sweep_id OR peer.id=o.run_id)
            LEFT JOIN week_video_work c ON c.video_id=v.video_id AND c.kind='comments' AND c.origin_run_id=(
                SELECT pick.origin_run_id FROM week_video_work pick WHERE pick.comment_video_id=v.video_id
                ORDER BY (pick.origin_run_id=o.run_id) DESC,pick.comment_attempt DESC LIMIT 1)
            LEFT JOIN week_video_observation_tasks mo ON mo.origin_run_id=m.origin_run_id AND mo.video_id=m.video_id AND mo.kind=m.kind
            LEFT JOIN week_video_observation_tasks co ON co.origin_run_id=c.origin_run_id AND co.video_id=c.video_id AND co.kind=c.kind";

function formatSessionVideo(array $video): array
{
    $video['published_at']=(int)$video['published_at'];
    $video['metrics_values']=$video['metrics_values']===null?null:json_decode($video['metrics_values'],true,4,JSON_THROW_ON_ERROR);
    $video['comments_attempt']=$video['comments_attempt']===null?null:(int)$video['comments_attempt'];
    $video['comments_count']=$video['comments_count']===null?null:(int)$video['comments_count'];
    return $video;
}

function weekRunDetail(PDO $db,array $session,?int $before): array
{
    require_once __DIR__.'/week_publications.php';
    $id=$session['id'];
    $r=query($db,'SELECT reason,scope_country,sweep_id,lane,range_start,scope_end,window_start,window_end,finished_at,authors,completed,skipped,partial,links,pages
        FROM week_publication_runs WHERE id=?',[$id])->fetch();
    $r['lane']=(int)$r['lane'];
    $totals=[];
    foreach (['authors','completed','skipped','partial','links','pages'] as $name) {
        $totals[$name]=(int)$r[$name]; unset($r[$name]);
    }
    if ($totals['skipped']>0) { $totals['partial']=weekPartialSkips($db,$id); }
    if ($session['status']==='failed' && (str_starts_with($r['reason']??'',WEEK_PROFILE_STUCK.' @') ||
        str_starts_with($r['reason']??'',WEEK_PROFILES_NOT_VISIBLE.' (') ||
        str_starts_with($r['reason']??'',WEEK_MISSING_SHARE_MORE) || str_starts_with($r['reason']??'',WEEK_UNVERIFIED_VIDEO_STOP))) {
        $last=query($db,'SELECT p.author_id,p.username FROM week_publication_runs w JOIN week_publication_pages p
            ON p.run_id=w.id AND p.seq=w.seq AND p.author_id=COALESCE(w.author_id,w.last_author) WHERE w.id=?',[$id])->fetch();
        if ($last) { $r['last_author']=$last+['url'=>'https://www.tiktok.com/@'.$last['username']]; }
    }
    $r['window_start']=(int)$r['window_start']; $r['window_end']=(int)$r['window_end'];
    $filter=$before===null?'':' AND p.seq<?';
    $pages=query($db,"SELECT p.seq,p.username,p.reason,p.created_at,COALESCE(p.sent_at,a.leased_at) AS sent_at,
        p.received_at,p.ended_at,f.followers,f.following,f.followers_text,f.following_text,f.followers_source,f.following_source,f.observed_at,IF(p.status='queued' AND a.status='leased','leased',p.status) AS status
        FROM week_publication_pages p LEFT JOIN week_profile_observations f ON f.run_id=p.run_id AND f.seq=p.seq
        LEFT JOIN device_task_attempts a ON p.status='queued' AND a.task_id=p.task_id AND a.attempt_no=1
        WHERE p.run_id=? $filter ORDER BY p.seq DESC LIMIT 10",$before===null?[$id]:[$id,$before])->fetchAll();
    if ($pages) {
        $videos=query($db,"SELECT o.seq,v.video_id,v.published_at,CONCAT('https://www.tiktok.com/@',p.username,'/video/',v.video_id) AS url,
                ".WEEK_VIDEO_WORK_FIELDS."
            FROM week_publication_observations o JOIN week_publication_videos v ON v.video_id=o.video_id
            JOIN week_publication_pages p ON p.run_id=o.run_id AND p.seq=o.seq
            ".WEEK_VIDEO_WORK_JOINS."
            WHERE o.run_id=? AND o.seq BETWEEN ? AND ? ORDER BY o.seq,v.published_at DESC,v.video_id",
            [$id,end($pages)['seq'],$pages[0]['seq']])->fetchAll();
        $byPage=[];
        foreach ($videos as $v) {
            $seq=$v['seq']; unset($v['seq']); $byPage[$seq][]=formatSessionVideo($v);
        }
        foreach ($pages as &$p) {
            $p['seq']=(int)$p['seq']; $p['videos']=$byPage[$p['seq']]??[];
            $fields=['followers','following','followers_text','following_text','followers_source','following_source','observed_at'];
            $profile=array_intersect_key($p,array_flip($fields));
            foreach (['followers','following'] as $key) { if ($profile[$key]!==null) { $profile[$key]=(int)$profile[$key]; } }
            $p=array_diff_key($p,$profile);
            $p['profile']=$profile['observed_at']===null?null:$profile;
        }
        unset($p);
    }
    $reasons=query($db,"SELECT reason,COUNT(*) AS count FROM week_publication_pages WHERE run_id=? AND status='skipped'
        GROUP BY reason ORDER BY count DESC,reason LIMIT 30",[$id])->fetchAll();
    foreach ($reasons as &$item) { $item['count']=(int)$item['count']; }
    unset($item);
    $prior=query($db,"SELECT o.video_id,o.author_id,o.username,o.canonical_url AS url,v.published_at,o.source_url,
        o.source_device_id,o.source_task_id,o.source_received_at,o.verified_at,'verified_legacy_link' AS provenance,
        ".WEEK_VIDEO_WORK_FIELDS." FROM week_verified_prior_videos o JOIN week_publication_videos v ON v.video_id=o.video_id
        ".WEEK_VIDEO_WORK_JOINS." WHERE o.run_id=? ORDER BY o.verified_at DESC,o.video_id LIMIT 20",[$id])->fetchAll();
    $priorTotal=count($prior)<20?count($prior):(int)query($db,'SELECT COUNT(*) FROM week_verified_prior_videos WHERE run_id=?',[$id])->fetchColumn();
    return $session+$r+['totals'=>$totals,'skip_reasons'=>$reasons,'batches'=>array_reverse($pages),
        'prior_videos'=>array_map('formatSessionVideo',$prior),'prior_videos_total'=>$priorTotal];
}

function deviceSessionDetail(PDO $db, array $session, ?int $before=null): array
{
    if ($session['type']==='WEEK_PUBLICATION_RUN') { return weekRunDetail($db,$session,$before); }
    if ($session['type']==='GEO_RUN') { return geoRunDetail($db,$session,$before); }
    if ($session['type']==='PUBLICATION_RUN') { return publicationRunDetail($db,$session,$before); }
    if ($session['source'] === 'server') {
        $row = query($db, 'SELECT started_at,finished_at,error,result AS summary,cursor_position,total,written,rejected
            FROM production_jobs WHERE id=?', [$session['id']])->fetch();
        return $session + $row;
    }
    $row = query($db, "SELECT a.leased_at AS started_at,a.completed_at AS received_at,
        CASE WHEN t.status IN ('succeeded','failed','cancelled') THEN t.updated_at
             WHEN t.status='queued' AND t.type IN ('FRESH_AUTHOR_GEO_V1','PUBLICATION_LINK_V1') THEN t.created_at+INTERVAL 2 MINUTE
             WHEN t.status='leased' THEN COALESCE(a.deliver_until,a.lease_expires_at) END AS finished_at,
        CASE WHEN t.type='PUBLICATION_LINK_V1' THEN JSON_UNQUOTE(JSON_EXTRACT(t.payload_json,'$.username')) END AS requested_username,
        a.error_code,a.error_message,a.result_json FROM device_tasks t
        LEFT JOIN device_task_attempts a ON a.task_id=t.task_id AND a.attempt_no=1 WHERE t.task_id=?", [$session['id']])->fetch();
    $result = json_decode($row['result_json'] ?? 'null', true);
    $username=$row['requested_username'];
    unset($row['result_json'],$row['requested_username']);
    if ($session['status']==='expired' || ($row['error_code']??'')==='LEASE_EXPIRED') {
        $row['received_at']=null;
        $row['error']=$row['started_at'] ? 'Время ожидания ответа телефона истекло.' : 'Телефон не забрал задание за две минуты.';
    } else {
        $row['error']=$row['error_message'] ?: $row['error_code'];
    }
    unset($row['error_message']);
    if ($session['type']==='FRESH_AUTHOR_GEO_V1' && isset($result['observations'])) {
        $cat=prodCatalogName();
        // Resolve only the small set from this accepted report, including feed-only authors.
        $observations=query($db, "SELECT o.uid,o.vid,o.role_name AS role,o.region,COALESCE(a.username,c.username) AS username
            FROM JSON_TABLE(?, '$[*]' COLUMNS(seq FOR ORDINALITY,uid VARCHAR(32) PATH '$.uid',vid VARCHAR(32) PATH '$.vid',
            role_name VARCHAR(16) PATH '$.role',region CHAR(2) PATH '$.region')) o
            LEFT JOIN `$cat`.poptracker_authors a ON a.id=CAST(o.uid AS BINARY)
            LEFT JOIN production_feed_candidates c ON c.author_uid=CAST(o.uid AS BINARY) ORDER BY o.seq",
            [json_encode($result['observations'],JSON_THROW_ON_ERROR)])->fetchAll();
        $row['observations']=$observations;
    } elseif ($session['type']===PUBLICATION_LINK_TASK) {
        $row['facts']=['username'=>$username];
        if (isset($result['url'])) { $row['facts']['url']=$result['url']; }
    } elseif (is_array($result)) {
        // Return operational fields only. Archive comment bodies and raw records stay on the server.
        $row['facts']=array_intersect_key($result,array_flip(['pong','agent_version','model','android_version',
            'duration_ms','elapsed_ms','record_count','status','completed','battery_percent','is_charging']));
        if (isset($result['comments'])) { $row['facts']['comments']=count($result['comments']); }
        if (isset($result['steps'])) { $row['facts']['steps']=count($result['steps']); }
    }
    return $session + $row;
}

function deviceSessions(PDO $db,string $device,bool $technical,?string $id,?int $before=null): array
{
    if ($before!==null && ($id===null || $before<2)) { reject(422,'invalid_batch'); }
    if (!isUuid($device) || ($id!==null && !isUuid($id))) { reject(422,'invalid_session'); }
    $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    $db->beginTransaction();
    try {
        $agent=query($db,"SELECT rethink_state AS state, DATE_FORMAT(rethink_reported_at,'%Y-%m-%dT%H:%i:%sZ') AS reported_at,
            (revoked_at IS NULL AND rethink_reported_at >= UTC_TIMESTAMP()-INTERVAL 150 SECOND) AS fresh
            FROM device_agents WHERE device_id=?",[$device])->fetch();
        if (!$agent) { reject(404,'unknown_device'); }
        $agent['fresh']=(bool)$agent['fresh'];
        $history=deviceSessionList($db,$device,$technical,null);
        $selected=$id===null ? ($history[0]??null) : (deviceSessionList($db,$device,$technical,$id)[0]??null);
        $proxyReady=query($db,'SELECT '.EXIT_READY_SQL.' AS ready FROM device_exit d WHERE d.device_id=?',[$device])->fetchColumn();
        $active=query($db,'SELECT id FROM geo_runs WHERE device_id=? AND active_slot=1',[$device])->fetchColumn();
        $joinTarget=query($db,"SELECT r.id AS run_id,r.device_id FROM week_publication_runs r
            WHERE r.active_slot=1 AND r.status='running' AND r.scope_country='ZA' AND r.device_id<>?
              AND NOT EXISTS(SELECT 1 FROM week_publication_runs partner WHERE partner.sweep_id=r.id AND partner.lane=2)
              AND NOT EXISTS(SELECT 1 FROM week_publication_runs own WHERE own.open_device=?)",[$device,$device])->fetch();
        $data=['background_publication'=>backgroundPublicationsEnabled($db,$device) ? backgroundPublicationState($db,$device) : null,
            'rethink_status'=>$agent['state']===null ? null : $agent,'week_publication_join_target'=>$joinTarget?:null,'week_publication_control'=>currentWeekControl($db,$device),
            'week_publication_capability_ready'=>latestPublicationClaimSupportsLinks($db,$device,WEEK_PUBLICATION_TASK)===true,
            'publication_control'=>currentPublicationControl($db,$device),
            'publication_capability_ready'=>latestPublicationClaimSupportsLinks($db,$device) === true,
            'geo_control'=>currentGeoControl($db,$device),'active_geo_run'=>$active?:null,'proxy_ready'=>$proxyReady === false ? null : (bool)$proxyReady,'sessions'=>$history,'selected'=>$selected ? deviceSessionDetail($db,$selected,$before) : null];
        $db->commit();
        return $data;
    } catch (Throwable $error) {
        $db->rollBack();
        throw $error;
    }
}
