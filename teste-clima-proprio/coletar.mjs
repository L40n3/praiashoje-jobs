// Pede os mesmos pontos ao programa do Open-Meteo ligado no job e à API pública,
// e guarda as respostas cruas em <saida>/<origem>-<api>.json para o comparar.mjs.
// Uso: node coletar.mjs local|publica <pasta de saída>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const [origem, saida] = process.argv.slice(2);
if (!["local", "publica"].includes(origem) || !saida) throw new Error("uso: node coletar.mjs local|publica <pasta>");
mkdirSync(saida, { recursive: true });

const pontos = JSON.parse(readFileSync(new URL("./pontos.json", import.meta.url), "utf8"));
const soSite = pontos.filter((p) => !p.chave.startsWith("relay-floripa:"));
const soClusters = soSite.filter((p) => !p.chave.startsWith("praia:"));

// A união do que as páginas, o /buscar e os relays pedem hoje.
const APIS = {
  forecast: {
    host: "https://api.open-meteo.com",
    pontos,
    consulta:
      "hourly=temperature_2m,apparent_temperature,wind_speed_10m,wind_direction_10m,precipitation_probability,precipitation,weather_code,uv_index,is_day" +
      "&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&past_days=1&forecast_days=8",
  },
  marine: {
    host: "https://marine-api.open-meteo.com",
    pontos: soClusters,
    consulta: "hourly=swell_wave_height,swell_wave_direction,swell_wave_period,sea_surface_temperature,sea_level_height_msl&forecast_days=8",
  },
  "air-quality": { host: "https://air-quality-api.open-meteo.com", pontos: soSite, consulta: "hourly=european_aqi&forecast_days=7" },
};

async function buscar(url, tentativas) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(origem === "local" ? 280_000 : 60_000) });
      const texto = await r.text();
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${texto.slice(0, 300)}`);
      return JSON.parse(texto);
    } catch (e) {
      console.log(`  tentativa ${i} falhou: ${e.message}`);
      if (i >= tentativas) throw e;
      await new Promise((ok) => setTimeout(ok, 10_000));
    }
  }
}

const tempos = {};
for (const [api, { host, pontos: ps, consulta }] of Object.entries(APIS)) {
  const base = origem === "local" ? "http://127.0.0.1:8080" : host;
  const url = `${base}/v1/${api}?latitude=${ps.map((p) => p.lat)}&longitude=${ps.map((p) => p.lng)}&${consulta}&timezone=America%2FSao_Paulo`;
  const t0 = Date.now();
  const lista = await buscar(url, origem === "local" ? 1 : 3);
  if (lista.length !== ps.length) throw new Error(`${api}: ${lista.length} respostas para ${ps.length} pontos`);
  tempos[api] = (Date.now() - t0) / 1000;
  console.log(`${origem} ${api}: ${ps.length} pontos em ${tempos[api].toFixed(1)} s`);
  writeFileSync(`${saida}/${origem}-${api}.json`, JSON.stringify(ps.map((p, i) => ({ chave: p.chave, ...lista[i] }))));
}

// Rodada de cada modelo nos dois lados: rodada diferente explica divergência.
const MODELOS = {
  dwd_icon_global_native: "api", dwd_icon_global_eps_native: "api", ncep_gfs013: "api", ncep_gefs025: "api", ecmwf_ifs: "api", ecmwf_ifs025: "api", ecmwf_ifs025_ensemble: "api",
  meteofrance_wave: "marine-api", meteofrance_currents: "marine-api", meteofrance_sea_surface_temperature: "marine-api", cams_global: "air-quality-api",
};
const rodadas = {};
for (const [modelo, h] of Object.entries(MODELOS)) {
  const raiz = origem === "local" ? "https://openmeteo.s3.amazonaws.com" : `https://${h}.open-meteo.com`;
  const m = await fetch(`${raiz}/data/${modelo}/static/meta.json`, { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const iso = (t) => (t ? new Date(t * 1000).toISOString().slice(0, 16) + "Z" : null);
  rodadas[modelo] = { rodada: iso(m?.last_run_initialisation_time), fim: iso(m?.data_end_time) };
}
writeFileSync(`${saida}/${origem}-meta.json`, JSON.stringify({ em: new Date().toISOString(), tempos, rodadas }, null, 1));
