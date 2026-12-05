<?php
declare(strict_types=1);

function claimClock(): string
{
    return (new DateTimeImmutable('now',new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
}

/** Store protocol fields only. Preserve missing fields, capability order and duplicates on rejected requests. */
function claimRequestFields(array $data): array
{
    $fields=[];
    if (isset($data['device_id']) && is_string($data['device_id']) && isUuid($data['device_id'])) {
        $fields['device_id']=$data['device_id'];
    }
    if (isset($data['agent_version']) && is_string($data['agent_version'])
        && preg_match('/\A[0-9A-Za-z._+ -]{1,32}\z/D',$data['agent_version'])) {
        $fields['agent_version']=$data['agent_version'];
    }
    if (isset($data['result_protocol']) && is_int($data['result_protocol'])) {
        $fields['result_protocol']=$data['result_protocol'];
    }
    if (isset($data['capabilities']) && is_array($data['capabilities']) && array_is_list($data['capabilities'])) {
        $fields['capabilities']=[];
        foreach (array_slice($data['capabilities'],0,32) as $cap) {
            $fields['capabilities'][]=is_string($cap) && preg_match('/\A[A-Z][A-Z0-9_]{0,47}\z/D',$cap) ? $cap : null;
        }
    }
    $filtered=count($fields)!==count($data);
    foreach ($fields as $key=>$value) {
        if ($value!==$data[$key]) { $filtered=true; }
    }
    return [json_encode((object)$fields,JSON_THROW_ON_ERROR),(int)$filtered];
}

function appendClaimHistory(PDO $db,string $at,string $method,?array $data,?array $device,int $status,string $outcome,?array $task): void
{
    [$json,$filtered]=$data===null ? [null,null] : claimRequestFields($data);
    query($db,"INSERT INTO device_claim_history(observed_at,source,http_method,http_status,outcome,
        device_id,device_online,request_json,request_filtered,task_id,attempt_id,task_type)
        VALUES(?,'farm',?,?,?,?,?,?,?,?,?,?)",[$at,preg_match('/\A[A-Z]{1,16}\z/D',$method)?$method:'OTHER',$status,$outcome,
        $device['device_id']??null,$device===null?null:(int)($device['status']==='online'),$json,$filtered,
        $task['task_id']??null,$task['attempt_id']??null,$task['type']??null]);
}

/** Errors are logged after rollback, without replacing the original HTTP error if storage is unavailable. */
function recordClaimError(?PDO $db,string $at,string $method,?array $data,?array $device,Throwable $error): void
{
    $api=$error instanceof ApiError;
    try {
        appendClaimHistory($db??database(),$at,$method,$data,$device,$api?$error->getCode():500,
            $api?$error->getMessage():'server_error',null);
    } catch (Throwable $logError) {
        error_log('Farm claim history write failed: '.get_class($logError).' ('.$logError->getCode().')');
    }
}
