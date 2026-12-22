import assert from "node:assert/strict";
import { test } from "node:test";
import { APIS, LACUNAS, faltas } from "./coletar.mjs";

const cfg = { hourly: ["swell_wave_height"], diasExigidos: 1 };
const ponto = (chave, valores, dia = "2026-01-02") => ({
  chave,
  hourly: { time: valores.map((_, h) => `${dia}T${String(h).padStart(2, "0")}:00`), swell_wave_height: valores },
});
const cheio = Array(24).fill(0);

test("dia completo passa, e zero é dado", () => assert.deepEqual(faltas([ponto("a", cheio)], cfg, "2026-01-02"), []));
test("uma hora vazia barra a publicação", () => assert.equal(faltas([ponto("a", [...cheio.slice(1), null])], cfg, "2026-01-02").length, 1));
test("resposta de outro dia barra a publicação", () => assert.equal(faltas([ponto("a", cheio, "2026-01-01")], cfg, "2026-01-02").length, 1));
test("lacuna conhecida do modelo de mar não barra", () =>
  assert.deepEqual(faltas([ponto("rs:litoral-medio-rs", Array(24).fill(null))], cfg, "2026-01-02"), []));
test("quantidade de pontos por API e lacunas que existem na lista", () => {
  assert.deepEqual(Object.values(APIS).map((a) => a.pontos.length), [58, 43, 48]);
  for (const c of Object.keys(LACUNAS)) assert.ok(APIS.marine.pontos.some((p) => p.chave === c), c);
});
