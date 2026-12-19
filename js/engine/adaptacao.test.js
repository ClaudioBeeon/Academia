import { test } from "node:test";
import assert from "node:assert/strict";
import { validarAdaptacao, resolverAdaptacao, aplicarAdaptacao } from "./adaptacao.js";
import { treinoDeHoje } from "./sessao.js";
import { sugerirProximaCarga } from "./progressao.js";
import { agruparSessoesPorExercicio } from "./estadoTreino.js";

const CATALOGO = [{ id: "hack", nome: "Hack" }, { id: "salto", nome: "Salto" }, { id: "leg", nome: "Leg press" }];
const item = (exercicioId, extra = {}) => ({ exercicioId, series: 2, repsMin: 8, repsMax: 10, cargaKg: 22.5, ...extra });
const registro = (atualizadaEm, exercicios = [item("hack")]) => ({ atualizadaEm, motivo: "perna leve", exercicios });
const adaptacao = (v) => validarAdaptacao(registro(v), CATALOGO).adaptacao;

test("valida e ignora item com id desconhecido ou números absurdos", () => {
  const r = validarAdaptacao(registro("v1", [item("hack"), item("nao_existe"), item("leg", { series: 40 })]), CATALOGO);
  assert.deepEqual(r.adaptacao.exercicios.map((e) => e.exercicioId), ["hack"]);
  assert.deepEqual(r.adaptacao.ignorados, ["nao_existe", "leg"]);
  assert.match(validarAdaptacao({ exercicios: [] }, CATALOGO).erro, /sem lista/);
});

test("antes da 1ª série vale a mais nova; recusada não volta, versão nova sim", () => {
  const v1 = adaptacao("v1");
  assert.equal(resolverAdaptacao({ recebida: v1 }).ativa, v1);
  assert.equal(resolverAdaptacao({ recebida: v1, fixada: { recusada: "v1" } }).ativa, null);
  assert.equal(resolverAdaptacao({ recebida: adaptacao("v2"), fixada: { recusada: "v1" } }).ativa.versaoId, "v2");
});

test("com série registrada, versão nova só avisa", () => {
  const v1 = adaptacao("v1");
  const r = resolverAdaptacao({ recebida: adaptacao("v2"), fixada: { ativa: v1, vista: "v1" }, temSeriesHoje: true });
  assert.equal(r.ativa, v1);
  assert.equal(r.novidade.versaoId, "v2");
  // começou sem adaptação nenhuma: também não troca sozinho
  const s = resolverAdaptacao({ recebida: v1, temSeriesHoje: true });
  assert.equal(s.ativa, null);
  assert.equal(s.novidade, v1);
});

test("aplica séries, reps e carga; quem já tem série não some", () => {
  const base = [{ id: "salto", nome: "Salto", seriesAlvo: 3, prescricao: { series: 3 } }];
  const r = aplicarAdaptacao({ exerciciosBase: base, todosExercicios: CATALOGO, adaptacao: adaptacao("v1") });
  assert.deepEqual(r.map((e) => e.id), ["hack"]);
  assert.equal(r[0].seriesAlvo, 2);
  assert.equal(r[0].prescricao.cargaAdaptada, 22.5);
  const comSerie = aplicarAdaptacao({ exerciciosBase: base, todosExercicios: CATALOGO, adaptacao: adaptacao("v1"), seriesFeitas: new Map([["salto", 1]]) });
  assert.deepEqual(comSerie.map((e) => e.id), ["hack", "salto"]);
  assert.equal(comSerie[1].mantidoDaFicha, true);
});

test("série adaptada não entra na progressão nem nos alertas", () => {
  const s = (carga, reps, extra = {}) => ({ carga, reps, rir: 2, tipoSerie: "normal", ...extra });
  const r = sugerirProximaCarga({
    historicoSessoes: [
      { data: "2026-12-19", series: [s(22.5, 10, { adaptado: true })] },
      { data: "2026-10-20", series: [s(45, 6), s(45, 6)] },
    ],
    faixaMin: 6, faixaMax: 8, rirAlvo: 2, incremento: 5,
  });
  assert.equal(r.carga, 45);
  const sessoes = agruparSessoesPorExercicio([{ exercicioId: "hack", data: "2026-12-19", ...s(22.5, 10, { adaptado: true }) }], "2026-12-30");
  assert.equal(sessoes.length, 0);
});

test("exercício já completo fica como estava ao aplicar a adaptação", () => {
  const base = [{ id: "hack", nome: "Hack", seriesAlvo: 2, prescricao: { series: 2 } }];
  const [feito] = aplicarAdaptacao({ exerciciosBase: base, todosExercicios: CATALOGO, adaptacao: adaptacao("v1"), seriesFeitas: new Map([["hack", 2]]) });
  assert.equal(feito.mantidoDaFicha, true);
  assert.equal(feito.prescricao.adaptadoNoah, undefined);
});

test("treino de hoje: dia aberto pela lista é reconhecido pelos exercícios e continua até finalizar", () => {
  const ficha = { dias: [{ numero: 4, exercicios: [{ exercicioId: "hack" }, { exercicioId: "leg" }] }, { numero: 5, exercicios: [{ exercicioId: "rosca" }] }] };
  const seriesDeHoje = [{ exercicioId: "hack", registradaEm: 1 }, { exercicioId: "leg", registradaEm: 2 }];
  const base = { seriesDeHoje, ficha, hoje: "2026-12-19", registroSequencia: { data: "2026-12-18", dia: 3, concluido: true } };
  assert.deepEqual(treinoDeHoje(base), { dia: 4, emAndamento: true, exercicioId: "leg" });
  assert.equal(treinoDeHoje({ ...base, marcador: { data: "2026-12-19", dia: 4, finalizado: true } }).emAndamento, false);
  assert.equal(treinoDeHoje({ ...base, seriesDeHoje: [] }), null);
});
