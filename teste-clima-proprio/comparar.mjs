// Compara <pasta>/local-*.json com <pasta>/publica-*.json, hora a hora, e imprime em Markdown.
// Uso: node comparar.mjs <pasta>
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const linear = (a, b) => Math.abs(a - b);
const angulo = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
const CHUVA = [51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99]; // a lista do clima-bucket.ts do site
const balde = (c) => (CHUVA.includes(c) ? 2 : c <= 1 ? 0 : 1);

// "plano" = limite escrito no plano. Os demais foram fixados antes da primeira rodada.
export const REGRAS = {
  forecast: {
    temperature_2m: { lim: 1, un: "°C", plano: true },
    apparent_temperature: { lim: 1, un: "°C" },
    wind_speed_10m: { lim: 3, un: "km/h", plano: true },
    wind_direction_10m: { lim: 20, un: "°", dist: angulo },
    precipitation_probability: { lim: 10, un: "p.p." },
    precipitation: { lim: 0.5, un: "mm" },
    weather_code: { lim: 0, un: "sol/nublado/chuva", dist: (a, b) => (balde(a) === balde(b) ? 0 : 1) },
    uv_index: { lim: 0.5, un: "" },
    is_day: { lim: 0, un: "" },
  },
  marine: {
    swell_wave_height: { lim: 0.1, un: "m", plano: true },
    swell_wave_direction: { lim: 20, un: "°", dist: angulo },
    swell_wave_period: { lim: 1, un: "s" },
    sea_surface_temperature: { lim: 0.5, un: "°C" },
    sea_level_height_msl: { lim: 0.05, un: "m" },
  },
  "air-quality": { european_aqi: { lim: 5, un: "AQI" } },
};

/** Junta os pontos numa linha de resultado. `dias` são as datas locais que contam.
 * Hora sem dado só no programa próprio conta como fora do limite, nunca some da conta. */
export function comparar(local, publica, variavel, { lim, dist = linear }, dias) {
  const r = { horas: 0, faltaLocal: 0, faltaPublica: 0, faltaAmbas: 0, ok: 0, iguais: 0, difs: [], pior: null };
  publica.forEach((p, i) => {
    const l = local[i];
    if (l.chave !== p.chave) throw new Error("pontos fora de ordem");
    const horaLocal = new Map(l.hourly.time.map((t, k) => [t, l.hourly[variavel]?.[k] ?? null]));
    p.hourly.time.forEach((t, k) => {
      if (!dias.includes(t.slice(0, 10))) return;
      r.horas++;
      const a = horaLocal.get(t) ?? null;
      const b = p.hourly[variavel]?.[k] ?? null;
      if (a === null && b === null) return void r.faltaAmbas++;
      if (a === null) return void r.faltaLocal++;
      if (b === null) return void r.faltaPublica++;
      const d = dist(a, b);
      r.difs.push(d);
      if (d === 0) r.iguais++;
      if (d <= lim + 1e-9) r.ok++;
      if (!r.pior || d > r.pior.d) r.pior = { d, chave: p.chave, t, a, b };
    });
  });
  r.difs.sort((x, y) => x - y);
  return r;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pasta = process.argv[2];
  const ler = (n) => JSON.parse(readFileSync(`${pasta}/${n}.json`, "utf8"));
  const pc = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "-");
  const n2 = (x) => (x === undefined ? "-" : String(Math.round(x * 100) / 100));
  const [ml, mp] = [ler("local-meta"), ler("publica-meta")];
  console.log(`Local em ${ml.em}; pública em ${mp.em}`);
  console.log(`Tempos (s): local ${JSON.stringify(ml.tempos)}; pública ${JSON.stringify(mp.tempos)}\n`);
  console.log("| modelo | rodada na Amazon | rodada na API pública | fim dos dados na Amazon |\n|---|---|---|---|");
  for (const [m, x] of Object.entries(ml.rodadas)) console.log(`| ${m} | ${x.rodada} | ${mp.rodadas[m].rodada}${mp.rodadas[m].rodada === x.rodada ? "" : " **≠**"} | ${x.fim} |`);

  for (const [titulo, de, ate] of [["D0 a D+4 (critério)", 0, 5], ["D+5 em diante (informativo)", 5, 8]]) {
    console.log(`\n### ${titulo}\n\n| variável | limite | horas | sem dado só no próprio | sem dado só na pública | sem dado nos dois | dentro do limite | iguais | p95 | máx. | pior caso (próprio × pública) |\n|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|`);
    for (const [api, regras] of Object.entries(REGRAS)) {
      const [l, p] = [ler(`local-${api}`), ler(`publica-${api}`)];
      const datas = [...new Set(p[0].hourly.time.map((t) => t.slice(0, 10)))];
      // Só o Forecast pede o dia anterior (past_days=1).
      const dias = datas.slice(api === "forecast" ? 1 : 0).slice(de, ate);
      for (const [v, regra] of Object.entries(regras)) {
        const r = comparar(l, p, v, regra, dias);
        const comDado = r.horas - r.faltaAmbas;
        const w = r.pior;
        console.log(`| ${v} | ${regra.lim} ${regra.un}${regra.plano ? " (plano)" : ""} | ${r.horas} | ${r.faltaLocal} | ${r.faltaPublica} | ${r.faltaAmbas} | ${pc(r.ok, comDado)} | ${pc(r.iguais, comDado)} | ${n2(r.difs[Math.floor(r.difs.length * 0.95)])} | ${n2(w?.d)} | ${w && w.d > 0 ? `${w.chave} ${w.t}: ${w.a} × ${w.b}` : "-"} |`);
      }
    }
  }

  console.log("\n### Resumo diário (Forecast) e grade\n");
  const [l, p] = [ler("local-forecast"), ler("publica-forecast")];
  for (const v of Object.keys(p[0].daily).filter((k) => k !== "time")) {
    let n = 0, iguais = 0, max = 0;
    p.forEach((x, i) => x.daily[v].forEach((b, k) => {
      const a = l[i].daily[v]?.[k] ?? null;
      n++;
      if (a === b) iguais++;
      else if (typeof a === "number" && typeof b === "number") max = Math.max(max, Math.abs(a - b));
      else max = Infinity;
    }));
    console.log(`- ${v}: ${iguais} de ${n} iguais; maior diferença ${n2(max)}`);
  }
  for (const api of Object.keys(REGRAS)) {
    const [a, b] = [ler(`local-${api}`), ler(`publica-${api}`)];
    const dif = b.filter((x, i) => ["latitude", "longitude", "elevation"].some((k) => x[k] !== a[i][k]));
    console.log(`- grade ${api}: ${b.length - dif.length} de ${b.length} pontos na mesma célula e altitude${dif.length ? ` (diferem: ${dif.map((x) => x.chave).join(", ")})` : ""}`);
  }
}
