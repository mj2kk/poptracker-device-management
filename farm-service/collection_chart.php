<?php
declare(strict_types=1);

function collectionChartWindow(array $settings, int $now): array
{
    $period = $settings['period'] ?? 'today';
    $requestedStep = $settings['step'] ?? 0;
    $zone = $settings['zone'] ?? 'UTC';
    if (!is_string($zone) || !in_array($zone, DateTimeZone::listIdentifiers(DateTimeZone::ALL_WITH_BC), true)
        || !in_array($requestedStep, [0,300,900,3600,14400,86400], true)) {
        reject(422,'invalid_chart_settings');
    }
    $tz = new DateTimeZone($zone);
    $today = (new DateTimeImmutable('@'.$now))->setTimezone($tz)->setTime(0,0);
    $start = $today;
    $dateEnd = $today->modify('+1 day');
    $duration = match ($period) {
        '5m' => 300, '15m' => 900, '1h' => 3600, 'today','7d','30d','month','custom' => 0,
        default => reject(422,'invalid_chart_period'),
    };
    if ($period === 'custom') {
        $from = $settings['from'] ?? '';
        $to = $settings['to'] ?? '';
        foreach ([$from,$to] as $day) {
            if (!is_string($day) || !preg_match('/^\d{4}-\d{2}-\d{2}$/D',$day)
                || !checkdate((int)substr($day,5,2),(int)substr($day,8,2),(int)substr($day,0,4))) {
                reject(422,'invalid_chart_dates');
            }
        }
        if ($from < '1970-01-01' || $from > $to || $to > $today->format('Y-m-d')) { reject(422,'invalid_chart_dates'); }
        $start = new DateTimeImmutable($from,$tz);
        $dateEnd = (new DateTimeImmutable($to,$tz))->modify('+1 day');
    } elseif ($period === 'month') {
        $start = $today->modify('first day of this month');
    } elseif ($period === '7d' || $period === '30d') {
        $start = $today->modify($period === '7d' ? '-6 days' : '-29 days');
    }
    $span = $duration ?: $dateEnd->getTimestamp()-$start->getTimestamp();
    // About 30–100 points in automatic mode. A manually selected five-minute
    // resolution fits an entire month; very long date ranges stay bounded.
    $target = $requestedStep ?: max(1, (int)ceil($span/100));
    $target = max($target,(int)ceil($span/10000));
    $steps = [10,30,60,300,900,1800,3600,14400,21600,43200,86400,604800,2592000,7776000,31536000];
    foreach ($steps as $step) { if ($step >= $target) break; }
    if ($duration > 0) {
        $step = min($step,$duration);
        $last = intdiv($now,$step)*$step;
        $queryStart = $now-$duration+1;
        $origin = intdiv($queryStart,$step)*$step;
        $end = $last+$step;
    } else {
        $origin = $start->getTimestamp();
        $end = $dateEnd->getTimestamp();
    }
    $until = min($end,$now+1);
    $edges = null;
    if ($step >= 86400) {
        $edges = [];
        $advance = '+'.intdiv($step,86400).' days';
        for ($date=$start; $date->getTimestamp()<$until; $date=$date->modify($advance)) {
            $edges[] = $date->getTimestamp();
        }
        $displayEnd = min($date->getTimestamp(),$end);
    } else {
        $displayEnd = min($end,$origin+((int)ceil(($until-$origin)/$step))*$step);
    }
    return ['from'=>$queryStart ?? $origin,'start'=>$origin,'end'=>$displayEnd,'until'=>$until,'step'=>$step,'zone'=>$zone,'daily'=>$edges];
}

function collectionChart(PDO $db, array $window, string $filter, array $journalParams): array
{
    $origin = $window['start'];
    $startSql = gmdate('Y-m-d H:i:s',$origin);
    $untilSql = gmdate('Y-m-d H:i:s',$window['until']);
    $step = $window['step'];
    $bindings = [$startSql];
    $elapsed = 'TIMESTAMPDIFF(SECOND,?,e.finished_at)';
    if ($window['daily'] !== null) {
        // Convert elapsed seconds to local calendar days without depending on MySQL time-zone tables.
        $changes = (new DateTimeZone($window['zone']))->getTransitions($origin,$window['until']);
        if ($changes && count($changes)>1) {
            $offset = $changes[0]['offset'];
            $offsetCase = ' CASE';
            foreach (array_reverse(array_slice($changes,1)) as $change) {
                $offsetCase .= ' WHEN e.finished_at >= ? THEN ?';
                array_push($bindings,gmdate('Y-m-d H:i:s',$change['ts']),$change['offset']-$offset);
            }
            $elapsed .= ' + '.$offsetCase.' ELSE 0 END';
        }
    }
    $sql = "SELECT FLOOR(($elapsed)/$step) AS slot,e.outcome,COUNT(*) AS n FROM collection_operations e
            WHERE $filter GROUP BY slot,e.outcome ORDER BY slot,e.outcome";
    $rows = [];
    foreach (query($db,$sql,[...$bindings,gmdate('Y-m-d H:i:s',$window['from']),$untilSql,...array_slice($journalParams,2)]) as $row) {
        $rows[] = [(int)$row['slot'],$row['outcome'],(int)$row['n']];
    }
    unset($window['until'],$window['from']);
    return $window + ['rows'=>$rows];
}
