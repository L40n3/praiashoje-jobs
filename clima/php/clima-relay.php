<?php
/**
 * clima-relay.php
 *
 * So leitura: devolve a previsao depositada pelo clima-relay-upload.php.
 *
 *   https://api.floripatrip.com/clima-relay.php?api=forecast
 *   https://api.floripatrip.com/clima-relay.php?api=marine
 *   https://api.floripatrip.com/clima-relay.php?api=air-quality
 *
 * O /buscar le isto no navegador do visitante, por isso o CORS aberto, como no
 * buscar-relay.php: dado publico, sem cookie nem credencial.
 * Coloque na RAIZ do subdominio api.floripatrip.com, sem edicao.
 */

declare(strict_types=1);

header('X-Content-Type-Options: nosniff');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, HEAD, OPTIONS');
header('Access-Control-Allow-Headers: If-None-Match');
header('Access-Control-Expose-Headers: ETag, Last-Modified, X-Relay-Signature, X-Relay-Signed-At');
header('Access-Control-Max-Age: 86400');

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// CLIMA_DATA_DIR so existe para teste local; no servidor vale o default.
define('DATA_DIR', getenv('CLIMA_DATA_DIR') ?: '/home1/laoneb51/data/clima');
const APIS = ['forecast', 'marine', 'air-quality'];

header('Content-Type: application/json; charset=utf-8');

$api = $_GET['api'] ?? '';
if (!is_string($api) || !in_array($api, APIS, true)) {
    http_response_code(400);
    echo json_encode(['erro' => 'Parametro api invalido.'], JSON_UNESCAPED_UNICODE);
    exit;
}
$arquivo = DATA_DIR . '/' . $api . '.json';

if (!is_file($arquivo) || !is_readable($arquivo)) {
    // 503, nao 404: o cliente trata como "sem previsao agora".
    http_response_code(503);
    echo json_encode(['erro' => 'Previsao indisponivel.'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Publicacao de 3 em 3 horas; quem le confere gerado_em antes de usar.
header('Cache-Control: public, max-age=600');
$mtime = filemtime($arquivo);
$etag = 'W/"' . md5('clima-' . $api . '-' . (string) $mtime) . '"';
header('ETag: ' . $etag);
header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $mtime) . ' GMT');

$sidecar = $arquivo . '.sig';
if (is_file($sidecar) && is_readable($sidecar)) {
    $sig = json_decode((string) file_get_contents($sidecar), true);
    if (is_array($sig)
        && is_string($sig['sig'] ?? null) && preg_match('/^[0-9a-f]{64}$/', $sig['sig'])
        && is_string($sig['ts'] ?? null) && strlen($sig['ts']) <= 40 && preg_match('/^[0-9TZ:.+\-]+$/', $sig['ts'])
    ) {
        header('X-Relay-Signature: ' . $sig['sig']);
        header('X-Relay-Signed-At: ' . $sig['ts']);
    }
}

$ifNoneMatch = $_SERVER['HTTP_IF_NONE_MATCH'] ?? null;
if ($ifNoneMatch !== null && trim($ifNoneMatch) === $etag) {
    http_response_code(304);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'HEAD') {
    exit;
}

readfile($arquivo);
