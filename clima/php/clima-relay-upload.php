<?php
/**
 * clima-relay-upload.php
 *
 * Recebe (POST) as previsoes do clima montadas pelo GitHub Actions
 * (praiashoje-jobs, clima/upload.mjs), uma API por vez
 * (?api=forecast|marine|air-quality), e grava em
 * /home1/laoneb51/data/clima/<api>.json. O irmao clima-relay.php serve.
 * Mesmo desenho do serra-hoje-relay-upload.php, sem historico.
 *
 * Coloque na RAIZ do subdominio api.floripatrip.com
 * (/home1/laoneb51/api.floripatrip.com/), sem edicao. O segredo NAO fica aqui:
 *
 * 1. Gere uma string aleatoria de 40+ caracteres, so deste endpoint.
 * 2. Em /home1/laoneb51/ft-secrets.php, acrescente:
 *      putenv('CLIMA_UPLOAD_SECRET=<a string do passo 1>');
 * 3. No GitHub (praiashoje-jobs): Settings -> Secrets and variables ->
 *    Actions -> "New repository secret":
 *      CLIMA_UPLOAD_URL    = https://api.floripatrip.com/clima-relay-upload.php
 *      CLIMA_UPLOAD_SECRET = (a MESMA string do passo 1)
 */

declare(strict_types=1);

const FT_SECRETS = '/home1/laoneb51/ft-secrets.php';
if (getenv('CLIMA_UPLOAD_SECRET') === false && is_file(FT_SECRETS)) {
    require_once FT_SECRETS;
}
define('SEGREDO', (string) getenv('CLIMA_UPLOAD_SECRET'));

// CLIMA_DATA_DIR so existe para teste local; no servidor vale o default.
define('DATA_DIR', getenv('CLIMA_DATA_DIR') ?: '/home1/laoneb51/data/clima');
const APIS = ['forecast', 'marine', 'air-quality'];
// O maior (forecast, 58 pontos) tem ~0,7 MB.
const TAMANHO_MAX = 4 * 1024 * 1024;

header('Content-Type: application/json; charset=utf-8');

function fim(int $status, array $corpo): void
{
    http_response_code($status);
    echo json_encode($corpo, JSON_UNESCAPED_UNICODE);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    fim(405, ['erro' => 'Use POST.']);
}

// Sem segredo configurado, recusa tudo: hash_equals('', '') seria verdadeiro.
if (strlen(SEGREDO) < 32) {
    fim(503, ['erro' => 'Segredo do relay nao configurado no servidor.']);
}

$enviado = $_SERVER['HTTP_X_RELAY_SECRET'] ?? '';
if (!is_string($enviado) || !hash_equals(SEGREDO, $enviado)) {
    fim(403, ['erro' => 'Segredo invalido.']);
}

$api = $_GET['api'] ?? '';
if (!is_string($api) || !in_array($api, APIS, true)) {
    fim(400, ['erro' => 'Parametro api invalido.']);
}

$corpo = file_get_contents('php://input');
if ($corpo === false || $corpo === '') {
    fim(400, ['erro' => 'Corpo vazio.']);
}
if (strlen($corpo) > TAMANHO_MAX) {
    fim(413, ['erro' => 'Arquivo grande demais.']);
}

$s = json_decode($corpo, true);
if (!is_array($s)) {
    fim(422, ['erro' => 'JSON invalido: ' . json_last_error_msg()]);
}

// Forma, nao conteudo: um run quebrado nao pode apagar o arquivo anterior.
if (($s['contrato'] ?? null) !== 'clima/1') {
    fim(422, ['erro' => 'contrato diferente de clima/1.']);
}
if (($s['api'] ?? null) !== $api) {
    fim(422, ['erro' => 'O arquivo e de outra api.']);
}
if (!isset($s['gerado_em']) || !is_string($s['gerado_em']) || strtotime($s['gerado_em']) === false) {
    fim(422, ['erro' => 'gerado_em ausente ou nao e uma data valida.']);
}
if (!isset($s['pontos']) || !is_array($s['pontos']) || count($s['pontos']) === 0) {
    fim(422, ['erro' => 'Campo pontos ausente, nao e lista, ou esta vazio.']);
}

// Assinatura do job: este PHP nao tem o segredo de assinatura, so guarda os
// dois headers num sidecar que o clima-relay.php devolve.
$assinatura = $_SERVER['HTTP_X_RELAY_SIGNATURE'] ?? null;
$assinadoEm = $_SERVER['HTTP_X_RELAY_SIGNED_AT'] ?? null;
$sidecar = null;
if (is_string($assinatura) && $assinatura !== '') {
    if (!preg_match('/^[0-9a-f]{64}$/', $assinatura)) {
        fim(422, ['erro' => 'X-Relay-Signature nao e HMAC-SHA256 hex.']);
    }
    if (!is_string($assinadoEm) || $assinadoEm === '' || strlen($assinadoEm) > 40 || strtotime($assinadoEm) === false) {
        fim(422, ['erro' => 'X-Relay-Signed-At ausente ou nao e uma data valida.']);
    }
    $sidecar = json_encode(['sig' => $assinatura, 'ts' => $assinadoEm]);
}

if (!is_dir(DATA_DIR) && !@mkdir(DATA_DIR, 0755, true)) {
    fim(500, ['erro' => 'Nao foi possivel criar ' . DATA_DIR]);
}

$destino = DATA_DIR . '/' . $api . '.json';
$tmp = $destino . '.tmp';
if (file_put_contents($tmp, $corpo) === false) {
    fim(500, ['erro' => 'Falha ao escrever arquivo temporario.']);
}
if (!rename($tmp, $destino)) {
    @unlink($tmp);
    fim(500, ['erro' => 'Falha ao mover arquivo temporario.']);
}

$destinoSig = $destino . '.sig';
if ($sidecar !== null) {
    $tmpSig = $destinoSig . '.tmp';
    if (file_put_contents($tmpSig, $sidecar) === false || !rename($tmpSig, $destinoSig)) {
        @unlink($tmpSig);
        fim(500, ['erro' => 'Arquivo gravado, mas falha ao gravar a assinatura.']);
    }
} else {
    @unlink($destinoSig);
}

fim(200, [
    'ok' => true,
    'api' => $api,
    'bytes' => strlen($corpo),
    'pontos' => count($s['pontos']),
    'gerado_em' => $s['gerado_em'],
    'assinado' => $sidecar !== null,
]);
