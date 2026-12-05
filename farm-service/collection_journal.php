<?php
declare(strict_types=1);

require_once __DIR__.'/collection_chart.php';

function collectionJournal(PDO $db, int $days, ?string $device, ?int $before, ?array $chart = null): array
{
    if (!in_array($days,[1,7],true) || ($device !== null && $device !== 'unassigned' && !isUuid($device)) || ($before !== null && $before < 1)) {
        reject(422,'invalid_collection_filter');
    }
    $now = time();
    $step = $days === 1 ? 3600 : 21600;
    $since = $now - $days * 86400;
    $filter = 'e.finished_at >= ? AND e.finished_at < ?';
    $params = [gmdate('Y-m-d H:i:s',$since),gmdate('Y-m-d H:i:s',$now+1)];
    if ($device === 'unassigned') {
        $filter .= ' AND e.device_id IS NULL';
    } elseif ($device !== null) {
        $filter .= ' AND e.device_id=?';
        $params[] = $device;
    }

    $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    $db->beginTransaction();
    try {
        $zero = array_fill_keys(['ok','partial','empty','duplicate','error','expired'],0);
        $totals = $zero;
        $historyEnd = intdiv($now,$step)*$step;
        $historyStart = $historyEnd-$days*86400;
        $buckets = [];
        for ($t=$historyStart; $t<$historyEnd; $t+=$step) {
            $buckets[$t] = ['time'=>gmdate('Y-m-d\TH:i:s\Z',$t),'counts'=>$zero];
        }
        // Count complete UTC intervals for the histogram and the rolling window for totals.
        $historyParams = $params;
        $historyParams[0] = gmdate('Y-m-d H:i:s',$historyStart);
        $sql = "SELECT FLOOR(TIMESTAMPDIFF(SECOND,'1970-01-01',e.finished_at)/$step)*$step AS bucket,e.outcome,
                       COUNT(*) AS n,SUM(e.finished_at>=?) AS in_period
                FROM collection_operations e WHERE $filter GROUP BY bucket,e.outcome";
        foreach (query($db,$sql,[$params[0],...$historyParams]) as $row) {
            $bucket=(int)$row['bucket'];
            if (isset($buckets[$bucket])) { $buckets[$bucket]['counts'][$row['outcome']] = (int)$row['n']; }
            $totals[$row['outcome']] += (int)$row['in_period'];
        }
        if ($chart !== null) {
            $series = ['activity'=>collectionChart($db,collectionChartWindow($chart,$now),$filter,$params)];
        } else {
            $minute = intdiv($now,60)*60;
            $minutes = [];
            for ($t=$minute-59*60; $t<=$minute; $t+=60) {
                $minutes[$t] = ['time'=>$t,'counts'=>$zero];
            }
            $liveParams = $params;
            $liveParams[0] = gmdate('Y-m-d H:i:s',$minute-59*60);
            foreach (query($db,"SELECT TIMESTAMPDIFF(MINUTE,'1970-01-01',e.finished_at)*60 AS bucket,e.outcome,COUNT(*) AS n
                FROM collection_operations e WHERE $filter GROUP BY bucket,e.outcome",$liveParams) as $row) {
                $minutes[(int)$row['bucket']]['counts'][$row['outcome']] = (int)$row['n'];
            }
            $series = ['minutes'=>array_values($minutes)];
        }

        // All phones stay in the comparison so the next row can be selected directly.
        $phones = query($db,"SELECT e.device_id,d.display_name,COUNT(*) AS n FROM collection_operations e
            LEFT JOIN device_agents d ON d.device_id=e.device_id WHERE e.finished_at >= ? AND e.finished_at < ?
            GROUP BY e.device_id,d.display_name ORDER BY n DESC,e.device_id",array_slice($params,0,2))->fetchAll();
        foreach ($phones as &$phone) { $phone['n']=(int)$phone['n']; }
        unset($phone);
        if ($chart !== null) {
            $head = query($db,"SELECT MAX(e.id) FROM collection_operations e WHERE $filter",$params)->fetchColumn();
            $db->commit();
            return ['totals'=>$totals,'buckets'=>array_values($buckets),'phones'=>$phones,'head'=>(string)($head ?: 0)]+$series;
        }
        if ($before !== null) {
            $boundary = query($db,'SELECT finished_at FROM collection_operations WHERE id=?',[$before])->fetchColumn();
            if ($boundary === false) { reject(422,'invalid_collection_cursor'); }
            $filter .= ' AND (e.finished_at < ? OR (e.finished_at = ? AND e.id < ?))';
            array_push($params,$boundary,$boundary,$before);
        }
        $rows = collectionRows($db,$filter,$params,21,0);
        $more = count($rows)>20;
        if ($more) { array_pop($rows); }
        $db->commit();
        return ['totals'=>$totals,'buckets'=>array_values($buckets),'phones'=>$phones,'rows'=>$rows,'more'=>$more]+$series;
    } catch (Throwable $e) {
        if ($db->inTransaction()) { $db->rollBack(); }
        throw $e;
    }
}

function collectionRows(PDO $db,string $filter,array $params,int $limit,int $offset): array
{
    $rows = query($db,"SELECT e.id,e.source,e.event_id,e.device_id,d.display_name,e.operation,e.started_at,e.finished_at,
            e.outcome,e.task_id,e.job_id,e.details FROM collection_operations e LEFT JOIN device_agents d ON d.device_id=e.device_id
            WHERE $filter ORDER BY e.finished_at DESC,e.id DESC LIMIT $limit OFFSET $offset",$params)->fetchAll();
    foreach ($rows as &$row) {
        $row['id'] = (string)$row['id'];
        $row['details'] = (object)array_filter(json_decode($row['details'],true,flags: JSON_THROW_ON_ERROR),static fn($v)=>$v!==null);
    }
    unset($row);
    return $rows;
}

function collectionPage(PDO $db,int $days,?string $device,int $page,int $size,?int $anchor,?int $asOf): array
{
    if (!in_array($days,[1,7],true) || !in_array($size,[10,20,50,100],true) || $page<1 || $page>10000000
        || (($anchor===null)!==($asOf===null)) || ($anchor!==null && ($anchor<0 || $asOf<1 || $asOf>time()+5))
        || ($device!==null && $device!=='unassigned' && !isUuid($device))) {
        reject(422,'invalid_collection_filter');
    }
    $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    $db->beginTransaction();
    try {
        $asOf ??= time();
        $anchor ??= (int)$db->query('SELECT COALESCE(MAX(id),0) FROM collection_operations')->fetchColumn();
        $filter = 'e.finished_at >= ? AND e.finished_at < ? AND e.id <= ?';
        $params = [gmdate('Y-m-d H:i:s',$asOf-$days*86400),gmdate('Y-m-d H:i:s',$asOf+1),$anchor];
        if ($device==='unassigned') { $filter .= ' AND e.device_id IS NULL'; }
        elseif ($device!==null) { $filter .= ' AND e.device_id=?'; $params[]=$device; }
        $total = (int)query($db,"SELECT COUNT(*) FROM collection_operations e WHERE $filter",$params)->fetchColumn();
        $page = min($page,max(1,(int)ceil($total/$size)));
        $rows = collectionRows($db,$filter,$params,$size,($page-1)*$size);
        $db->commit();
        return ['rows'=>$rows,'total'=>$total,'page'=>$page,'per_page'=>$size,'anchor'=>(string)$anchor,'as_of'=>$asOf];
    } catch (Throwable $e) {
        if ($db->inTransaction()) { $db->rollBack(); }
        throw $e;
    }
}
