<?php
/**
 * clima-cron.php
 *
 * Dispara o workflow `relay-clima` (GitHub Actions, praiashoje-jobs), que roda
 * o programa do Open-Meteo e publica as previsoes em api.floripatrip.com.
 * Copia do serra-hoje-cron.php com o alvo trocado.
 *
 * Coloque em /home1/laoneb51/cron/clima-cron.php, sem edicao. Usa o MESMO
 * token dos outros crons (PRAIASHOJE_GH_DISPATCH_TOKEN no ft-secrets.php).
 */

// ENTRADA DE CRON (em comentario de linha, nunca no docblock: a barra depois
// do asterisco fecharia o bloco):
//
//   20 */3 * * * /usr/bin/php /home1/laoneb51/cron/clima-cron.php >> /home1/laoneb51/cron/clima-cron.log 2>&1
//
// O :20 nao coincide com os outros crons (:00/:30, :15, :45 e :50).

declare(strict_types=1);

const LOG_FILE = '/home1/laoneb51/cron/clima-cron.log';

const GH_OWNER = 'L40n3';
const GH_REPO = 'praiashoje-jobs';
const GH_WORKFLOW = 'relay-clima.yml';
const GH_REF = 'main';

const FT_SECRETS = '/home1/laoneb51/ft-secrets.php';
if (getenv('PRAIASHOJE_GH_DISPATCH_TOKEN') === false && is_file(FT_SECRETS)) {
    require_once FT_SECRETS;
}
define('GH_TOKEN', (string) getenv('PRAIASHOJE_GH_DISPATCH_TOKEN'));

const HTTP_TIMEOUT = 20; // segundos

function log_msg(string $msg): void
{
    $linha = '[' . date('Y-m-d H:i:s') . '] ' . $msg . PHP_EOL;
    $dir = dirname(LOG_FILE);
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    @file_put_contents(LOG_FILE, $linha, FILE_APPEND);
    echo $linha;
}

/** Uma tentativa de disparo. Devolve [status, corpo, erro_curl]; sucesso é 204. */
function disparar(): array
{
    $url = 'https://api.github.com/repos/' . GH_OWNER . '/' . GH_REPO
        . '/actions/workflows/' . GH_WORKFLOW . '/dispatches';

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['ref' => GH_REF]),
        CURLOPT_TIMEOUT => HTTP_TIMEOUT,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_HTTPHEADER => [
            'Accept: application/vnd.github+json',
            'Authorization: Bearer ' . GH_TOKEN,
            'X-GitHub-Api-Version: 2022-11-28',
            'Content-Type: application/json',
            // A API do GitHub responde 403 sem User-Agent.
            'User-Agent: praiashoje-clima-cron',
        ],
    ]);
    $corpo = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $erro = curl_errno($ch) ? ('errno ' . curl_errno($ch) . ' - ' . curl_error($ch)) : '';
    curl_close($ch);

    return [$status, is_string($corpo) ? $corpo : '', $erro];
}

if (GH_TOKEN === '') {
    log_msg('ERRO: PRAIASHOJE_GH_DISPATCH_TOKEN nao configurado em ' . FT_SECRETS . ' — nada disparado.');
    exit(1);
}

// Retry único para 5xx transitório; 401/403/404/422 são configuração.
$ultimo = '';
for ($tentativa = 1; $tentativa <= 2; $tentativa++) {
    [$status, $corpo, $erro] = disparar();

    if ($status === 204) {
        log_msg('OK: workflow ' . GH_WORKFLOW . ' disparado em ' . GH_REF
            . ($tentativa > 1 ? ' (2a tentativa)' : ''));
        exit(0);
    }

    $ultimo = $erro !== ''
        ? ('curl: ' . $erro)
        : ('HTTP ' . $status . ' - ' . substr(trim($corpo), 0, 300));

    if (in_array($status, [401, 403, 404, 422], true) || $tentativa === 2) {
        break;
    }

    log_msg('falhou (' . $ultimo . ') — retry em 5s');
    sleep(5);
}

log_msg('ERRO: nao consegui disparar — ' . $ultimo);
exit(1);
