<?php
declare(strict_types=1);

// Both the CLI and task selection evaluate this predicate using the database clock.
// An assignment with any missing report field is explicitly unready.
const EXIT_READY_SQL = 'IF(EXISTS(SELECT 1 FROM device_agents ra WHERE ra.device_id=d.device_id AND ra.rethink_state IS NOT NULL),
    EXISTS(SELECT 1 FROM device_agents ra WHERE ra.device_id=d.device_id AND ra.revoked_at IS NULL
        AND ra.rethink_state="socks5_active" AND ra.rethink_proxy_id=d.proxy_id
        AND ra.rethink_reported_at>=UTC_TIMESTAMP()-INTERVAL 150 SECOND),
    COALESCE(LOWER(d.reported_proxy_id)=LOWER(d.proxy_id)
    AND d.reported_up=1 AND d.consent=1
    AND d.reported_at>=UTC_TIMESTAMP()-INTERVAL 150 SECOND, 0))';

function exitTableMissing(PDOException $error): bool
{
    return ($error->errorInfo[1] ?? null) === 1146; // MySQL ER_NO_SUCH_TABLE
}

function exitHostOk(string $host): bool
{
    if ($host === '' || strlen($host) > 253) { return false; }
    if (preg_match('/^[0-9.]+$/D', $host)) {
        return filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false;
    }
    return filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME) !== false;
}

function assertExitFields(string $host, int $port, string $username, string $password): void
{
    if (!exitHostOk($host) || $port < 1 || $port > 65535
        || !preg_match('/^[\x20-\x7e]{0,255}$/D', $username)
        || !preg_match('/^[\x20-\x7e]{0,255}$/D', $password)
        || ($username === '' && $password !== '')) {
        reject(422, 'invalid_exit');
    }
}

function lockExitDevice(PDO $db, string $device): void
{
    // dispatch() takes the same parent lock before every heartbeat and claim.
    if (!query($db, 'SELECT device_id FROM device_agents WHERE device_id=? FOR UPDATE', [$device])->fetchColumn()) {
        reject(404, 'unknown_device');
    }
}

// CLI commands are unconditional. The dashboard supplies the UUID from its form,
// or an empty string when creating an assignment seen as absent.
function checkExitVersion(PDO $db, string $device, ?string $expected): void
{
    if ($expected === null) { return; }
    $current = query($db, 'SELECT proxy_id FROM device_exit WHERE device_id=?', [$device])->fetchColumn();
    if (($current ?: '') !== $expected) { reject(409, 'exit_changed'); }
}

function setDeviceExit(PDO $db, string $device, string $host, int $port, string $username, ?string $password, ?string $expected = null): string
{
    assertExitFields($host, $port, $username, $password ?? '');
    $db->beginTransaction();
    try {
        lockExitDevice($db, $device);
        checkExitVersion($db, $device, $expected);
        if ($password === null) {
            // Retain a secret only for the same destination and login, under the device lock.
            $password = query($db, 'SELECT password FROM exit_proxies WHERE proxy_id=? AND host=?
                AND port=? AND BINARY username=BINARY ?', [$expected, $host, $port, $username])->fetchColumn();
            if ($password === false) { reject(422, 'invalid_exit'); }
        }
        $id = deviceId();
        query($db, 'INSERT INTO exit_proxies (proxy_id,host,port,username,password,created_at)
            VALUES (?,?,?,?,?,UTC_TIMESTAMP())', [$id, $host, $port, $username, $password]);
        query($db, 'INSERT INTO device_exit (device_id,proxy_id,updated_at) VALUES (?,?,UTC_TIMESTAMP())
            ON DUPLICATE KEY UPDATE proxy_id=?,updated_at=UTC_TIMESTAMP(),
            reported_proxy_id=NULL,reported_up=NULL,consent=NULL,reported_at=NULL', [$device, $id, $id]);
        $db->commit();
        return $id;
    } catch (Throwable $error) {
        if ($db->inTransaction()) { $db->rollBack(); }
        throw $error;
    }
}

function clearDeviceExit(PDO $db, string $device, ?string $expected = null): void
{
    $db->beginTransaction();
    try {
        lockExitDevice($db, $device);
        checkExitVersion($db, $device, $expected);
        if (!query($db, 'DELETE FROM device_exit WHERE device_id=?', [$device])->rowCount()) {
            reject(404, 'unknown_device');
        }
        $db->commit();
    } catch (Throwable $error) {
        if ($db->inTransaction()) { $db->rollBack(); }
        throw $error;
    }
}

function heartbeatExit(PDO $db, string $device, array $data): ?array
{
    $hasReport = array_key_exists('exit_report', $data);
    if ($hasReport) {
        $report = $data['exit_report'];
        // The first 0.7.0 build sent an integer generation instead of a UUID.
        // It can keep heartbeating, but can never attest an assigned UUID.
        $legacy = $report instanceof stdClass && ($data['agent_version'] ?? '') === '0.7.0'
            && !property_exists($report, 'proxy_id') && is_int($report->generation ?? null);
        if (!$report instanceof stdClass || (!$legacy && !property_exists($report, 'proxy_id'))
            || (($report->proxy_id ?? null) !== null && !(is_string($report->proxy_id) && isUuid(strtolower($report->proxy_id))))
            || !is_bool($report->up ?? null) || !is_bool($report->consent ?? null)) {
            reject(422, 'invalid_exit_report');
        }
    }
    try {
        if ($hasReport) {
            query($db, 'UPDATE device_exit SET reported_proxy_id=?,reported_up=?,consent=?,reported_at=UTC_TIMESTAMP()
                WHERE device_id=?', [$report->proxy_id ?? null, (int)$report->up, (int)$report->consent, $device]);
        }
        $row = query($db, "SELECT p.proxy_id,'socks5' AS scheme,p.host,p.port,p.username,p.password
            FROM device_exit d JOIN exit_proxies p ON p.proxy_id=d.proxy_id WHERE d.device_id=?", [$device])->fetch();
    } catch (PDOException $error) {
        if (exitTableMissing($error)) { return null; }
        throw $error;
    }
    if (!$row) { return null; }
    $row['port'] = (int)$row['port'];
    return $row;
}

function findDeviceExit(PDO $db, string $device): ?array
{
    $row = query($db, "SELECT d.proxy_id,p.host,p.port,p.username,'set' AS password,LENGTH(p.password)>0 AS has_password,
        d.reported_proxy_id,d.reported_up,d.consent,DATE_FORMAT(d.reported_at,'%Y-%m-%dT%H:%i:%sZ') AS reported_at,
        ".EXIT_READY_SQL.' AS ready FROM device_exit d JOIN exit_proxies p ON p.proxy_id=d.proxy_id
        WHERE d.device_id=?', [$device])->fetch();
    if (!$row) { return null; }
    $row['port'] = (int)$row['port'];
    $row['ready'] = (bool)$row['ready'];
    $row['has_password'] = (bool)$row['has_password'];
    foreach (['reported_up', 'consent'] as $field) {
        if ($row[$field] !== null) { $row[$field] = (bool)$row[$field]; }
    }
    return $row;
}

function showDeviceExit(PDO $db, string $device): array
{
    return findDeviceExit($db, $device) ?? reject(404, 'unknown_device');
}
