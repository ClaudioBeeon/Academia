import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import "fake-indexeddb/auto";
import { openDatabase, get, put } from "./db.js";
import { baixarExerciciosNoah } from "./exerciciosNoah.js";
import { validarExercicioNoah } from "../engine/exercicioNoah.js";
import { cargaInicialSugerida } from "../engine/progressao.js";
import { montarOrientacaoPersonal } from "../engine/personal.js";
import { aplicarAjustesSessaoDoDia } from "./ajustesSessao.js";

const dados = (extra = {}) => ({
  nome: "Salto lateral", musculoPrimario: "quadriceps", tipo: "potencia", equipamento: "peso_corporal", incrementoMinimo_kg: 0,
  cargaSugerida: { kg: 5, texto: "leve" }, prescricaoPadrao: { series: 3, repsMin: 3, repsMax: 5 }, ...extra,
});
const deps = (linhas) => ({
  isConfiguredImpl: () => true,
  getUsuarioImpl: async () => ({ id: "u" }),
  getClienteImpl: async () => {
    const consulta = { select: () => consulta, eq: () => consulta, then: (ok) => ok({ data: linhas, error: null }) };
    return { from: () => consulta };
  },
});
const linha = (record_key, data, updated_at = "t1", deleted = false) => ({ record_key, data, updated_at, deleted });

test("valida o cadastro: recusa campo errado e não deixa passar HTML nem imagem", () => {
  assert.equal(validarExercicioNoah("Salto Lateral", dados()).erro, "id inválido");
  assert.ok(validarExercicioNoah("salto", dados({ musculoPrimario: "coxa" })).erro);
  assert.ok(validarExercicioNoah("salto", dados({ tipo: "x" })).erro);
  assert.ok(validarExercicioNoah("salto", null).erro);
  const { exercicio } = validarExercicioNoah("salto", dados({ nome: "Salto <img src=x>", imagemUrl: "https://x", observacoesExecucao: "<b>oi</b>" }));
  assert.equal(exercicio.nome, "Salto img src=x");
  assert.equal(exercicio.observacoesExecucao, "boi/b");
  assert.equal("imagemUrl" in exercicio, false);
  assert.deepEqual([exercicio.fatorVolume, exercicio.prescricaoPadrao.potencia, exercicio.origem], [0, true, "noah"]);
});

test("baixa, atualiza e remove; o catálogo do app e exercício já treinado ficam", async () => {
  const db = await openDatabase();
  await put(db, "exercicios", { id: "leg", nome: "Leg press" });
  assert.equal(await baixarExerciciosNoah(db, deps([linha("salto", dados()), linha("leg", dados({ nome: "Outro" })), linha("ruim", {})])), true);
  assert.equal((await get(db, "exercicios", "salto")).nome, "Salto lateral");
  assert.equal((await get(db, "exercicios", "leg")).nome, "Leg press");
  assert.equal(await get(db, "exercicios", "ruim"), undefined);

  // Mesma versão: não desfaz o que a pessoa escreveu. Versão nova: atualiza e guarda a imagem.
  await put(db, "exercicios", { ...(await get(db, "exercicios", "salto")), observacoesExecucao: "minha", imagemUrl: "u" });
  assert.equal(await baixarExerciciosNoah(db, deps([linha("salto", dados())])), false);
  assert.equal((await get(db, "exercicios", "salto")).observacoesExecucao, "minha");
  assert.equal(await baixarExerciciosNoah(db, deps([linha("salto", dados({ nome: "Salto novo" }), "t2")])), true);
  assert.deepEqual([(await get(db, "exercicios", "salto")).nome, (await get(db, "exercicios", "salto")).imagemUrl], ["Salto novo", "u"]);

  await put(db, "historicoSeries", { exercicioId: "salto", data: "2026-12-29", carga: 0, reps: 3 });
  assert.equal(await baixarExerciciosNoah(db, deps([linha("salto", {}, "t3", true)])), false, "já treinado não sai");
  await baixarExerciciosNoah(db, deps([linha("pulo", dados())]));
  assert.equal(await baixarExerciciosNoah(db, deps([linha("pulo", {}, "t3", true)])), true);
  assert.equal(await get(db, "exercicios", "pulo"), undefined);
  db.close();
});

test("carga sugerida: fixa, por percentual e sem referência", () => {
  assert.equal(cargaInicialSugerida({ cargaSugerida: { kg: 5, texto: "leve" }, incremento: 2.5 }).carga, 5);
  const pct = { percentualDe: { exercicioId: "livre", nome: "agachamento livre", percentual: 60 }, texto: "" };
  assert.equal(cargaInicialSugerida({ cargaSugerida: pct, sessoesReferencia: [{ data: "d", series: [{ carga: 80, reps: 5 }] }], incremento: 2.5 }).carga, 47.5);
  const sem = cargaInicialSugerida({ cargaSugerida: pct, incremento: 2.5 });
  assert.equal(sem.carga, null);
  assert.match(sem.motivo, /ainda não tem agachamento livre/);
  const { itens } = montarOrientacaoPersonal({ sugestao: { carga: 5, motivo: "m", inicial: true }, cfg: { repsMin: 3, repsMax: 3, rirAlvo: 4, descansoSegundos: 90 }, totalSeries: 3, prescricao: { potencia: true } });
  assert.equal(itens[0].destaque, "5 kg (sugestão)");
});

test("os 4 exercícios do vídeo estão no catálogo com sugestão, e como extra usam as séries do cadastro", async () => {
  const { exercicios } = JSON.parse(await readFile(new URL("../../data/exercicios.json", import.meta.url), "utf8"));
  assert.equal(new Set(exercicios.map((e) => e.id)).size, exercicios.length, "id repetido");
  for (const id of ["pogo_com_peso", "depth_jump_com_peso", "pinned_squat", "nordic_curl"]) {
    assert.ok(exercicios.find((e) => e.id === id)?.cargaSugerida, id);
  }
  const [extra] = aplicarAjustesSessaoDoDia([], exercicios, {}, [], new Set(), { extras: ["pinned_squat"] });
  assert.deepEqual([extra.seriesAlvo, extra.prescricao.repeticoes], [4, { min: 3, max: 5 }]);
});
