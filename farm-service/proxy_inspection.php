<?php
declare(strict_types=1);

function assignedProxyForInspection(PDO $db, string $device, string $version): array
{
    $proxy = query($db, 'SELECT p.host,p.port,p.username,p.password FROM device_exit d
        JOIN exit_proxies p ON p.proxy_id=d.proxy_id WHERE d.device_id=? AND p.proxy_id=?',
        [$device, $version])->fetch();
    if (!$proxy) { reject(409, 'exit_changed'); }
    return $proxy;
}

function publicProxyAddress(string $host): ?string
{
    if (!exitHostOk($host)) { return null; }
    $addresses = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : gethostbynamel($host);
    // Pin the validated address in cURL so the proxy hostname cannot resolve a second time.
    foreach ($addresses ?: [] as $address) {
        if (filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_GLOBAL_RANGE)) {
            return $address;
        }
    }
    if (!filter_var($host, FILTER_VALIDATE_IP)) {
        foreach (dns_get_record($host, DNS_AAAA) ?: [] as $record) {
            $ip = $record['ipv6'] ?? '';
            if (preg_match('/^[23][0-9a-f]{3}:/i', $ip) && stripos($ip, '2002:') !== 0
                && filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6 | FILTER_FLAG_GLOBAL_RANGE)) {
                return '['.$ip.']';
            }
        }
    }
    return null;
}

function proxyLookupResult(int $status, string $body): array
{
    if ($status === 429) { return ['success'=>false, 'message'=>'Достигнут лимит ipwho.is. Попробуйте позже.']; }
    if ($status !== 200) { return ['success'=>false, 'message'=>"ipwho.is вернул HTTP $status."]; }
    $data = json_decode($body, true);
    if (!is_array($data) || ($data['success'] ?? false) !== true
        || !is_string($data['ip'] ?? null) || !filter_var($data['ip'], FILTER_VALIDATE_IP)
        || !is_string($data['country_code'] ?? null) || !preg_match('/^[A-Z]{2}$/D', $data['country_code'])) {
        return ['success'=>false, 'message'=>'ipwho.is не вернул IP и страну.'];
    }
    return ['success'=>true, 'ip'=>$data['ip'], 'country_code'=>$data['country_code']];
}

function checkAssignedProxy(array $proxy): array
{
    $start = hrtime(true);
    $address = publicProxyAddress($proxy['host']);
    if ($address === null) { return ['success'=>false, 'message'=>'Не найден публичный адрес прокси.']; }
    $remaining = 20000 - (int)((hrtime(true) - $start) / 1000000);
    $timeout = ['success'=>false, 'message'=>'Прокси не ответил за 20 секунд.'];
    if ($remaining <= 0) { return $timeout; }
    $response = '';
    $curl = curl_init('https://ipwho.is/');
    curl_setopt_array($curl, [
        CURLOPT_PROXY=>$address, CURLOPT_PROXYPORT=>(int)$proxy['port'], CURLOPT_PROXYTYPE=>CURLPROXY_SOCKS5_HOSTNAME,
        CURLOPT_PROXYUSERNAME=>$proxy['username'], CURLOPT_PROXYPASSWORD=>$proxy['password'], CURLOPT_NOPROXY=>'',
        CURLOPT_TIMEOUT_MS=>$remaining, CURLOPT_FOLLOWLOCATION=>false,
        CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2, CURLOPT_HTTPHEADER=>['Accept: application/json'],
        CURLOPT_WRITEFUNCTION=>static function ($handle, string $chunk) use (&$response): int {
            if (strlen($response) + strlen($chunk) > 65536) { return 0; }
            $response .= $chunk;
            return strlen($chunk);
        },
    ]);
    if (curl_exec($curl) === false) {
        $message = match (curl_errno($curl)) {
            CURLE_OPERATION_TIMEDOUT => $timeout['message'],
            CURLE_COULDNT_CONNECT => 'Не удалось подключиться к прокси.',
            CURLE_PEER_FAILED_VERIFICATION, CURLE_SSL_CONNECT_ERROR => 'Ошибка защищённого соединения с ipwho.is.',
            CURLE_WRITE_ERROR => 'Слишком большой ответ ipwho.is.',
            default => 'Прокси отклонил соединение или авторизацию.',
        };
        return ['success'=>false, 'message'=>$message];
    }
    return proxyLookupResult((int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE), $response);
}
