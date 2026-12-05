<?php
declare(strict_types=1);
require dirname(__DIR__).'/farm.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
$preDispatchClaim=null;
$data=null;
try {
    $path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    if ($path===FARM_PREFIX.'tasks/claim') { $preDispatchClaim=claimClock(); }
    $methods = [FARM_PREFIX.'enroll'=>'POST', FARM_PREFIX.'heartbeat'=>'POST', FARM_PREFIX.'display'=>'POST', FARM_PREFIX.'me'=>'GET',FARM_PREFIX.'devices'=>'GET',FARM_PREFIX.'tasks/claim'=>'POST'];
    $isResult = preg_match('~^'.FARM_PREFIX.'tasks/'.UUID_PATTERN.'/result$~D', $path) === 1;
    if ($isResult) { $methods[$path]='POST'; }
    if (!isset($methods[$path])) { reject(404, 'not_found'); }
    if ($_SERVER['REQUEST_METHOD'] !== $methods[$path]) {
        header('Allow: '.$methods[$path]);
        reject(405, 'method_not_allowed');
    }
    if ($methods[$path] === 'POST') {
        if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') {
            reject(415, 'expected_json');
        }
        $limit = $isResult ? COLLECTION_MAX_BYTES : 4096;
        $body = file_get_contents('php://input', false, null, 0, $limit + 1);
        if (strlen($body) > $limit) { reject(413, 'body_too_large'); }
        $obj = json_decode($body, false, 8);
        if (!is_object($obj)) { reject(400, 'invalid_json'); }
        $isObservation = $isResult && ($obj->result->kind ?? null)==='comments' && is_array($obj->result->comments ?? null) && strlen($body)<=32768;
        if (strlen($body)>4096 && !isset($obj->result->records) && !$isObservation && !($isResult && isset($obj->result->videos) && strlen($body)<=16384)) { reject(413,'body_too_large'); }
        $data = (array)$obj;
    }
    $route = substr($path, strlen(FARM_PREFIX));
    $db=database();
    $receivedAt=$preDispatchClaim;
    $preDispatchClaim=null;
    $response = dispatch($db, $route, $data??[], $_SERVER['HTTP_AUTHORIZATION'] ?? '', $receivedAt);
    if ($response === null) { http_response_code(204); exit; }
    http_response_code($route === 'enroll' ? 201 : 200);
} catch (ApiError $error) {
    if ($preDispatchClaim!==null) { recordClaimError($db??null,$preDispatchClaim,$_SERVER['REQUEST_METHOD'],$data,null,$error); }
    http_response_code($error->getCode());
    $response = ['error' => $error->getMessage()];
} catch (Throwable $error) {
    if ($preDispatchClaim!==null) { recordClaimError($db??null,$preDispatchClaim,$_SERVER['REQUEST_METHOD'],$data,null,$error); }
    error_log('Farm API failed: '.get_class($error).' ('.$error->getCode().')');
    http_response_code(500);
    $response = ['error' => 'server_error'];
}
echo json_encode($response, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
