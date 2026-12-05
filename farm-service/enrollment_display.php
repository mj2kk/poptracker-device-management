<?php
declare(strict_types=1);

/** A random per-issuance nonce and a private Farm key reproduce only the matching short-lived code. */
function enrollmentDisplayKey(): ?string
{
    $path=getenv('FARM_ENROLLMENT_DISPLAY_KEY_FILE') ?: '/etc/poptracker-farm/enrollment-display.key';
    if (!is_file($path)) { return null; }
    $key=file_get_contents($path);
    if (!is_string($key) || strlen($key)!==32) { throw new RuntimeException('enrollment_display_key_unavailable'); }
    return $key;
}

function displayEnrollmentCode(string $device,string $nonce,string $key): string
{
    return strtoupper(substr(hash_hmac('sha256',"farm-enroll-v1|".$device."|".$nonce,$key),0,16));
}

/** Read or create one invitation under the same locks as Android enrollment and revocation. */
function currentEnrollment(PDO $db, string $device, bool $allowInitial): array
{
    if (!isUuid($device)) { reject(422,'invalid_device'); }
    $key = enrollmentDisplayKey();
    if ($key === null) { reject(409,'Код недоступен для показа.'); }
    for ($attempt = 1; ; $attempt++) {
        $db->beginTransaction();
        try {
            $invite = query($db,"SELECT code_hash,display_nonce,replaces_token_hash,
                used_at IS NULL AND expires_at>UTC_TIMESTAMP() AS active,
                DATE_FORMAT(expires_at,'%Y-%m-%dT%H:%i:%sZ') AS expires_at
                FROM enrollment_codes WHERE device_id=? FOR UPDATE",[$device])->fetch();
            $agent = query($db,'SELECT display_name,token_hash,revoked_at FROM device_agents WHERE device_id=? FOR UPDATE',[$device])->fetch();
            if ($agent && $agent['revoked_at'] !== null) { reject(409,'Доступ телефона отозван.'); }

            $code = null;
            if ($invite && $invite['active'] && $invite['display_nonce'] !== null
                && $invite['replaces_token_hash'] === ($agent['token_hash'] ?? null) && ($agent || $allowInitial)) {
                $candidate = displayEnrollmentCode($device,$invite['display_nonce'],$key);
                if (hash_equals($invite['code_hash'],hash('sha256',$candidate,true))) {
                    $code = $candidate;
                    $expires = $invite['expires_at'];
                }
            }
            if ($code === null) {
                if (!$agent) { reject(409,'Действующий код для показа отсутствует.'); }
                $nonce = random_bytes(16);
                $code = displayEnrollmentCode($device,$nonce,$key);
                $values = [$agent['display_name'],hash('sha256',$code,true),$nonce,$agent['token_hash'],$device];
                if ($invite) {
                    query($db,'UPDATE enrollment_codes SET display_name=?,code_hash=?,display_nonce=?,replaces_token_hash=?,
                        expires_at=UTC_TIMESTAMP()+INTERVAL 10 MINUTE,used_at=NULL WHERE device_id=?',$values);
                } else {
                    query($db,'INSERT INTO enrollment_codes(display_name,code_hash,display_nonce,replaces_token_hash,device_id,expires_at)
                        VALUES(?,?,?,?,?,UTC_TIMESTAMP()+INTERVAL 10 MINUTE)',$values);
                }
                $expires = query($db,"SELECT DATE_FORMAT(expires_at,'%Y-%m-%dT%H:%i:%sZ') FROM enrollment_codes WHERE device_id=?",[$device])->fetchColumn();
            }
            $db->commit();
            return ['code'=>$code,'expires_at'=>$expires];
        } catch (Throwable $e) {
            if ($db->inTransaction()) { $db->rollBack(); }
            // A pruned invitation has no row to lock until the first concurrent reveal inserts it.
            if ($attempt < 3 && $e instanceof PDOException && in_array((int)($e->errorInfo[1] ?? 0),[1062,1213],true)) { continue; }
            throw $e;
        }
    }
}

function issueReenrollment(PDO $db,string $device): array
{
    $invite = currentEnrollment($db,$device,false);
    return ['device_id'=>$device,'expires_at'=>$invite['expires_at']];
}

const ACTIVE_ENROLLMENT_SQL = "e.used_at IS NULL AND e.expires_at>UTC_TIMESTAMP() AND e.display_nonce IS NOT NULL
    AND ((e.replaces_token_hash IS NULL AND a.device_id IS NULL) OR (a.revoked_at IS NULL AND e.replaces_token_hash=a.token_hash))";

function pendingEnrollmentCards(PDO $db): array
{
    return query($db,"SELECT e.device_id,e.display_name,DATE_FORMAT(e.expires_at,'%Y-%m-%dT%H:%i:%sZ') AS expires_at
        FROM enrollment_codes e LEFT JOIN device_agents a ON a.device_id=e.device_id
        WHERE ".ACTIVE_ENROLLMENT_SQL."
        ORDER BY e.expires_at DESC,e.device_id")->fetchAll();
}

function revealEnrollmentCode(PDO $db,string $device): array
{
    return currentEnrollment($db,$device,true);
}
