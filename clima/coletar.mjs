// Pede as previsões ao programa do Open-Meteo ligado no próprio job (ver relay-clima.yml)
// e escreve relay-out/clima/<api>.json. A resposta de cada ponto vai como o programa devolveu.
// Falta de dado além das lacunas conhecidas derruba o job: nada é publicado e fica o arquivo anterior.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const OUT_DIR = path.join(process.env.RELAY_OUT_DIR ?? path.resolve("relay-out"), "clima");
const PROGRAMA = "http://127.0.0.1:8080";
const AMAZON = "https://openmeteo.s3.amazonaws.com/data";

const PONTOS = JSON.parse(readFileSync(new URL("./pontos.json", import.meta.url), "utf8"));
const DO_SITE = PONTOS.filter((p) => !p.chave.startsWith("relay-floripa:"));
const REGIONAIS = DO_SITE.filter((p) => !p.chave.startsWith("praia:"));

// `diasExigidos`: hoje + N-1 dias completos. O ar vai menos longe porque o modelo (CAMS) cobre 5 dias a contar da rodada.
export const APIS = {
  forecast: {
    pontos: PONTOS,
    hourly: ["temperature_2m", "apparent_temperature", "wind_speed_10m", "wind_direction_10m", "precipitation_probability", "precipitation", "weather_code", "uv_index", "is_day"],
    resto: "&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&past_days=1&forecast_days=8",
    diasExigidos: 5,
    modelos: ["dwd_icon_global_native", "dwd_icon_global_eps_native", "ncep_gfs013", "ncep_gefs025", "ecmwf_ifs", "ecmwf_ifs025", "ecmwf_ifs025_ensemble"],
  },
  marine: {
    pontos: REGIONAIS,
    // O programa 1.10.1 procura a célula do mar 1/24° a nordeste do dado (open-meteo#2495). Tirar ao passar para a 1.10.2.
    desvio: 1 / 24,
    hourly: ["swell_wave_height", "swell_wave_direction", "swell_wave_period", "sea_surface_temperature", "sea_level_height_msl"],
    resto: "&forecast_days=8",
    diasExigidos: 5,
    modelos: ["meteofrance_wave", "meteofrance_currents", "meteofrance_sea_surface_temperature"],
  },
  "air-quality": { pontos: DO_SITE, hourly: ["european_aqi"], resto: "&forecast_days=7", diasExigidos: 3, modelos: ["cams_global"] },
};

// Pontos que o modelo de mar não cobre. A API pública também devolve vazio neles (22/12/2026).
const ONDA = ["swell_wave_height", "swell_wave_direction", "swell_wave_period"];
export const LACUNAS = {
  "pr:baia-de-antonina": [...ONDA, "sea_surface_temperature", "sea_level_height_msl"],
  "rs:litoral-medio-rs": ONDA,
};

/** Lista o que falta nos dias exigidos, a partir de `hoje` (AAAA-MM-DD em São Paulo). Vazia = pode publicar. */
export function faltas(pontos, { hourly, diasExigidos }, hoje) {
  const saida = [];
  for (const p of pontos) {
    const inicio = p.hourly?.time?.indexOf(`${hoje}T00:00`) ?? -1;
    if (inicio < 0) {
      saida.push(`${p.chave}: sem o dia de hoje`);
      continue;
    }
    for (const v of hourly) {
      if (LACUNAS[p.chave]?.includes(v)) continue;
      const serie = p.hourly[v]?.slice(inicio, inicio + diasExigidos * 24) ?? [];
      const boas = serie.filter(Number.isFinite).length;
      if (boas < diasExigidos * 24) saida.push(`${p.chave} ${v}: ${boas} de ${diasExigidos * 24} horas`);
    }
  }
  return saida;
}

/** Quando rodou cada modelo que alimenta a resposta. Só informa: não decide a publicação. */
async function rodadas(modelos) {
  const pares = await Promise.all(
    modelos.map(async (m) => {
      const t = await fetch(`${AMAZON}/${m}/static/meta.json`, { signal: AbortSignal.timeout(20_000) })
        .then((r) => r.json())
        .then((j) => j.last_run_initialisation_time * 1000)
        .catch(() => NaN);
      if (!(Date.now() - t < 60 * 3600_000)) console.log(`::warning::modelo ${m} sem rodada nas últimas 60 horas`);
      return [m, Number.isFinite(t) ? new Date(t).toISOString() : null];
    }),
  );
  return Object.fromEntries(pares);
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const problemas = [];
  for (const [api, cfg] of Object.entries(APIS)) {
    const t0 = Date.now();
    const url =
      `${PROGRAMA}/v1/${api}?latitude=${cfg.pontos.map((p) => p.lat + (cfg.desvio ?? 0))}&longitude=${cfg.pontos.map((p) => p.lng + (cfg.desvio ?? 0))}` +
      `&hourly=${cfg.hourly}${cfg.resto}&timezone=America%2FSao_Paulo`;
    const res = await fetch(url, { signal: AbortSignal.timeout(240_000) });
    if (!res.ok) throw new Error(`${api}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const lista = await res.json();
    if (lista.length !== cfg.pontos.length) throw new Error(`${api}: ${lista.length} respostas para ${cfg.pontos.length} pontos`);

    const pontos = cfg.pontos.map((p, i) => ({ chave: p.chave, ...lista[i] }));
    const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const f = faltas(pontos, cfg, hoje);
    problemas.push(...f.map((x) => `${api} ${x}`));
    console.log(`${api}: ${pontos.length} pontos em ${((Date.now() - t0) / 1000).toFixed(1)} s, ${f.length} falta(s)`);

    const retrato = {
      contrato: "clima/1",
      api,
      gerado_em: new Date().toISOString(),
      fonte: { nome: "Open-Meteo.com", url: "https://open-meteo.com/", licenca: "CC BY 4.0" },
      rodadas: await rodadas(cfg.modelos),
      pontos,
    };
    writeFileSync(path.join(OUT_DIR, `${api}.json`), JSON.stringify(retrato));
  }
  if (problemas.length) {
    console.error(`Nada será publicado. Faltou dado:\n${problemas.slice(0, 40).join("\n")}`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
