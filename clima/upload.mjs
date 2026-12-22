/**
 * upload.mjs — publica as previsões do clima em api.floripatrip.com.
 *
 * Um POST por API para `clima-relay-upload.php?api=forecast|marine|air-quality`, com o
 * mesmo desenho do serra-hoje/upload.mjs: segredo
 * compartilhado em X-Relay-Secret, assinatura HMAC opcional (chave
 * "clima-<api>") e o desafio de cookie da HostGator.
 *
 * Env:
 *   RELAY_OUT_DIR             — mesma pasta do coletar.mjs (default ./relay-out)
 *   CLIMA_UPLOAD_URL      — https://api.floripatrip.com/clima-relay-upload.php
 *   CLIMA_UPLOAD_SECRET   — o mesmo valor de CLIMA_UPLOAD_SECRET no ft-secrets.php
 *   RELAY_SIGNING_SECRET      — (opcional) assina os arquivos
 */

import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import * as path from 'node:path';

const OUT_DIR = path.join(process.env.RELAY_OUT_DIR ?? path.resolve('relay-out'), 'clima');
const URL_UPLOAD = process.env.CLIMA_UPLOAD_URL ?? '';
const SECRET = process.env.CLIMA_UPLOAD_SECRET ?? '';
const SIGNING_SECRET = process.env.RELAY_SIGNING_SECRET ?? '';
const APIS = ['forecast', 'marine', 'air-quality'];

const log = (m) => console.log(`[${new Date().toISOString()}] ${m}`);

function assinar(chave, assinadoEm, corpo) {
  return createHmac('sha256', SIGNING_SECRET).update(`${chave}\n${assinadoEm}\n`).update(corpo).digest('hex');
}

// Desafio de cookie da HostGator ("Bot Protection"): em vez de responder, o
// servidor devolve HTML mandando gravar um cookie e recarregar.
const DESAFIO_RE = /document\.cookie\s*=\s*"([^"=]+)=([^";]*)/;
let cookieDesafio = null;

async function enviar(api, corpo) {
  const headers = { 'content-type': 'application/json', 'x-relay-secret': SECRET };
  if (SIGNING_SECRET) {
    const assinadoEm = new Date().toISOString();
    headers['x-relay-signed-at'] = assinadoEm;
    headers['x-relay-signature'] = assinar(`clima-${api}`, assinadoEm, corpo);
  }
  const url = `${URL_UPLOAD}?api=${api}`;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: cookieDesafio ? { ...headers, cookie: cookieDesafio } : headers,
        body: corpo,
        signal: AbortSignal.timeout(30_000),
      });
      const txt = await res.text();
      if (res.ok) {
        log(`  ${api}: OK (${corpo.length} bytes) ${txt.trim()}`);
        return true;
      }
      const m = txt.match(DESAFIO_RE);
      if (m && tentativa < 3) {
        cookieDesafio = `${m[1]}=${m[2]}`;
        log(`  ${api}: desafio de cookie da hospedagem (HTTP ${res.status}); reenviando com o cookie`);
        continue;
      }
      log(`  ${api}: HTTP ${res.status} — ${txt.slice(0, 200)}`);
    } catch (e) {
      log(`  ${api}: erro de rede (tentativa ${tentativa}) — ${e?.message ?? e}`);
    }
    if (tentativa < 3) await new Promise((r) => setTimeout(r, 2000));
  }
  return false;
}

async function main() {
  if (!URL_UPLOAD || !SECRET) {
    console.error('CLIMA_UPLOAD_URL e CLIMA_UPLOAD_SECRET são obrigatórios.');
    return 1;
  }
  if (!SIGNING_SECRET) log('AVISO: RELAY_SIGNING_SECRET ausente — publicando SEM assinatura.');
  let ok = true;
  for (const api of APIS) {
    // Bytes, não string: a assinatura é sobre o que o PHP vai guardar.
    const corpo = await readFile(path.join(OUT_DIR, `${api}.json`));
    ok = (await enviar(api, corpo)) && ok;
  }
  log(`FIM: ${ok ? 'publicado' : 'FALHOU'}.`);
  return ok ? 0 : 1;
}

main()
  .then((c) => process.exit(c))
  .catch((e) => {
    console.error('upload: erro fatal —', e?.message ?? e);
    process.exit(1);
  });
