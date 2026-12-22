import assert from "node:assert/strict";
import { test } from "node:test";
import { REGRAS, comparar } from "./comparar.mjs";

const ponto = (v, valores) => [{ chave: "x", hourly: { time: ["2026-01-01T00:00", "2026-01-01T01:00", "2026-01-02T00:00"], [v]: valores } }];
const dia = ["2026-01-01"];

test("hora sem dado só no próprio não some da conta, e dia fora do recorte não entra", () => {
  const r = comparar(ponto("t", [10, null, 99]), ponto("t", [10.5, 11, 0]), "t", { lim: 1 }, dia);
  assert.deepEqual([r.horas, r.ok, r.faltaLocal, r.difs.length], [2, 1, 1, 1]);
});
test("direção dá a volta no norte", () => {
  const r = comparar(ponto("d", [350, 10, 0]), ponto("d", [10, 100, 0]), "d", REGRAS.forecast.wind_direction_10m, dia);
  assert.deepEqual(r.difs, [20, 90]);
  assert.equal(r.ok, 1);
});
test("código de tempo compara o rótulo que o site mostra", () => {
  const r = comparar(ponto("c", [0, 3, 0]), ponto("c", [1, 61, 0]), "c", REGRAS.forecast.weather_code, dia);
  assert.equal(r.ok, 1);
});
