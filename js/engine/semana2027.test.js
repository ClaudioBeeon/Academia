// Semana de 4 treinos com dia certo (ficha de 2027), com a ficha de verdade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agendaDeHoje, determinarDiaDaSessao, diasDaFicha, obterDiaPorNumero, tituloDaSessao, pernasRestritas, temAgenda } from "./sequenciaSemanal.js";
import { prepararSessaoDoDia } from "./contextoSessao.js";
import { aplicarVersaoCurta, calcularSemanaDoBloco, cardioNaData, descreverSemana } from "./fichaFixa.js";
import { cargaDePartidaDoPlano } from "./progressao.js";
import { calcularCoberturaMuscular } from "./cobertura.js";
import { expandirContribuicoes } from "./volume.js";
import { resumirPeso, marcoDeHoje } from "./pesoSemana.js";

const ler = (nome) => JSON.parse(readFileSync(new URL(`../../data/${nome}.json`, import.meta.url), "utf8"));
const ficha = ler("ficha");
const catalogo = ler("exercicios").exercicios;
const protocolo = ler("protocolo");
const VOLEI = ler("perfil").diasVolei;
const porId = new Map(catalogo.map((e) => [e.id, e]));
const serie = (data, exercicioId) => ({ data, exercicioId, musculo: porId.get(exercicioId).musculoPrimario, carga: 10, reps: 10 });
const sessao = (hoje, numero, series = [], semanaDoBloco = 2) => prepararSessaoDoDia({
  todosExercicios: catalogo, protocolo, todasAsSeries: series, hoje, diaInfo: obterDiaPorNumero(numero, ficha), ficha, semanaDoBloco,
});
// 2027-01-05 é terça.
const SEMANA = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"];
const treinada = [serie("2027-01-05", "supino_inclinado_halteres"), serie("2027-01-06", "rosca_direta_barra_w"), serie("2027-01-08", "supino_reto_maquina")];

test("a ficha tem 4 treinos, 56 séries, e todo exercício existe no catálogo", () => {
  assert.equal(temAgenda(ficha), true);
  assert.deepEqual(ficha.dias.map((d) => d.exercicios.reduce((s, e) => s + e.series, 0)), [17, 15, 16, 8]);
  for (const d of ficha.dias) {
    assert.equal(d.totalSeries, d.exercicios.reduce((s, e) => s + e.series, 0));
    for (const e of d.exercicios) {
      const x = porId.get(e.exercicioId);
      assert.ok(x, e.exercicioId);
      assert.equal(e.cargaDePartida % x.incrementoMinimo_kg, 0, `${e.exercicioId}: carga fora do degrau`);
      assert.ok(d.musculos.includes(x.musculoPrimario), `${d.letra}: ${x.musculoPrimario}`);
    }
  }
});

test("cada dia da semana cai no treino certo; segunda, quinta e sábado são folga", () => {
  const agenda = SEMANA.slice(1).map((d) => agendaDeHoje(ficha, d, treinada));
  assert.deepEqual(agenda.map((a) => (a.folga ? "folga" : a.dia)), [1, 2, "folga", 3, "folga", 4]);
  const segunda = agendaDeHoje(ficha, "2027-01-11", treinada);
  assert.deepEqual([segunda.folga, segunda.dia, segunda.data], [true, 1, "2027-01-12"]);
});

test("antes de 05/01 é tudo folga, e o próximo é o treino A", () => {
  for (const d of ["2027-01-01", "2027-01-03", "2027-01-04"]) {
    assert.deepEqual(agendaDeHoje(ficha, d), { dia: 1, folga: true, data: "2027-01-05", recuperando: false });
  }
});

test("peito nunca em dias seguidos; perna nunca em dia de vôlei nem na véspera", () => {
  const com = (musculo) => ficha.dias.filter((d) => d.exercicios.some((e) => porId.get(e.exercicioId).musculoPrimario === musculo)).map((d) => d.diaDaSemana);
  const peito = com("peito");
  for (const d of peito) assert.ok(!peito.includes((d + 1) % 7), `peito no dia ${d} e no seguinte`);
  for (const data of SEMANA.slice(1)) {
    const a = agendaDeHoje(ficha, data, treinada);
    const dia = obterDiaPorNumero(a.dia, ficha);
    const temPerna = dia.exercicios.some((e) => ["quadriceps", "posterior_coxa", "gluteo"].includes(porId.get(e.exercicioId).musculoPrimario));
    assert.equal(temPerna, Boolean(dia.temPerna));
    if (!a.folga && temPerna) assert.equal(pernasRestritas(data, VOLEI), false, data);
  }
});

test("faltou na quarta: o B aparece na quinta; treinou na quarta: quinta é folga", () => {
  const so = (...datas) => treinada.filter((s) => datas.includes(s.data));
  const a = agendaDeHoje(ficha, "2027-01-07", so("2027-01-05"));
  assert.deepEqual([a.dia, a.folga, a.recuperando], [2, false, true]);
  assert.equal(agendaDeHoje(ficha, "2027-01-07", so("2027-01-05", "2027-01-06")).folga, true);
  // Só aquecimento não conta como treino feito.
  assert.equal(agendaDeHoje(ficha, "2027-01-07", [{ ...serie("2027-01-06", "rosca_direta_barra_w"), tipoSerie: "aquecimento" }]).recuperando, true);
});

test("faltou no dia forte: o supino entra no começo do treino seguinte, uma vez só", () => {
  const quarta = sessao("2027-01-06", 2);
  assert.equal(quarta.exerciciosHoje[0].id, "supino_inclinado_halteres");
  assert.equal(quarta.exerciciosHoje[0].seriesAlvo, 4);
  assert.equal(quarta.reposicao.diaDaSemana, 2);
  assert.equal(quarta.exerciciosHoje.length, 7);
  // Reposto na quarta, não volta na quinta; e a sexta, que já é forte, não acumula.
  const reposto = [serie("2027-01-06", "supino_inclinado_halteres")];
  assert.equal(sessao("2027-01-08", 3, reposto).reposicao, null);
  assert.equal(sessao("2027-01-08", 3, []).reposicao, null);
  // Faltou na sexta: entra no domingo.
  assert.equal(sessao("2027-01-10", 4, treinada.slice(0, 2)).exerciciosHoje[0].id, "supino_reto_maquina");
  // Semana em dia: nada a repor. Card de um dia futuro também não.
  assert.equal(sessao("2027-01-06", 2, treinada).reposicao, null);
  assert.equal(sessao("2027-01-06", 4, []).reposicao, null);
  // Falta de antes do plano não conta.
  assert.equal(sessao("2027-01-05", 1, []).reposicao, null);
});

test("o dia aberto ou corrigido hoje vale até a data virar; dia 5 da ficha velha é ignorado", () => {
  const opcoes = { diasVolei: VOLEI, ficha, todasAsSeries: treinada };
  assert.equal(determinarDiaDaSessao({ dia: 3, data: "2027-01-06" }, "2027-01-06", opcoes), 3);
  assert.equal(determinarDiaDaSessao({ dia: 3, data: "2027-01-06" }, "2027-01-08", opcoes), 3);
  assert.equal(determinarDiaDaSessao({ dia: 5, data: "2027-01-05" }, "2027-01-05", opcoes), 1);
  assert.equal(determinarDiaDaSessao(null, "2027-01-10", opcoes), 4);
});

test("ficha sem dia da semana continua no rodízio, com os títulos dela", () => {
  const outra = { dias: [1, 2, 3, 4, 5].map((numero) => ({ numero, titulo: `T${numero}`, exercicios: [] })) };
  assert.equal(temAgenda(outra), false);
  assert.equal(determinarDiaDaSessao({ dia: 4, data: "2027-01-05" }, "2027-01-06", { ficha: outra }), 5);
  assert.equal(obterDiaPorNumero(5, outra).titulo, "T5");
  assert.equal(diasDaFicha(null).length, 5);
});

const pecas = (semana) => ficha.dias.flatMap((d) => sessao("2027-06-01", d.numero, [], semana).exerciciosHoje);
const somaPeito = (semana) => pecas(semana).filter((e) => e.musculoPrimario === "peito").reduce((s, e) => s + e.seriesAlvo, 0);

test("peito: 10 séries da semana 1 à 6, sem série extra; 7 é metade", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(somaPeito), [10, 10, 10, 10, 10, 10]);
  assert.equal(somaPeito(7), 5);
  assert.equal(descreverSemana(5, ficha.mesociclo), "base");
  assert.equal(calcularSemanaDoBloco(ficha.inicioPlano, "2027-02-16"), 7);
});

test("semana cumprida não acusa nenhum músculo abaixo do alvo", () => {
  for (const semana of [1, 2]) {
    const series = pecas(semana).flatMap((e) => Array.from({ length: e.seriesAlvo }, () => serie("2027-01-10", e.id)));
    const abaixo = calcularCoberturaMuscular({
      seriesUltimos7Dias: expandirContribuicoes(series, catalogo), definicaoFase: protocolo.volumeSemanalPorFase.definicao,
    }).filter((m) => m.abaixoDoAlvo || (m.max != null && m.atual > m.max));
    assert.deepEqual(abaixo, [], `semana ${semana}`);
  }
});

test("versão curta: 3 exercícios, peito dentro nos dias de peito, e o que já começou não some", () => {
  for (const d of ficha.dias) {
    const curta = aplicarVersaoCurta(sessao("2027-06-01", d.numero).exerciciosHoje);
    assert.equal(curta.length, 3, d.letra);
    assert.ok(curta.reduce((s, e) => s + e.seriesAlvo, 0) <= 7);
    if (d.musculos.includes("peito")) assert.equal(curta[0].musculoPrimario, "peito");
  }
  const comStiff = aplicarVersaoCurta(sessao("2027-06-01", 3).exerciciosHoje, new Map([["stiff_halteres", 1]]));
  assert.ok(comStiff.some((e) => e.id === "stiff_halteres"));
});

test("carga de partida vale só até a primeira sessão normal do plano", () => {
  const prescricao = ficha.dias[0].exercicios[0];
  const s = (data, extra = {}) => ({ data, series: [{ carga: 16, reps: 8, ...extra }] });
  const pedir = (sessoes) => cargaDePartidaDoPlano({ prescricao, inicioPlano: ficha.inicioPlano, sessoes });
  assert.equal(pedir([]).carga, 18);
  assert.equal(pedir([s("2026-12-27")]).carga, 18);
  assert.equal(pedir([s("2027-01-12", { adaptado: true })]).carga, 18, "treino adaptado não conta");
  assert.equal(pedir([s("2027-01-05")]), null);
  assert.equal(cargaDePartidaDoPlano({ prescricao: {}, inicioPlano: "2027-01-05" }), null);
});

test("peso: média de 7 dias, comparação só com 3 pesagens nas duas semanas", () => {
  const p = (data, peso_kg) => ({ data, peso_kg });
  const antes = [p("2027-01-11", 74), p("2027-01-13", 74.2), p("2027-01-15", 73.8)];
  const depois = [p("2027-01-18", 73.5), p("2027-01-20", 73.6), p("2027-01-22", 73.4), p("2027-01-22", 73.3)];
  const r = resumirPeso([...antes, ...depois], "2027-01-22");
  assert.deepEqual([r.manhas, r.media, r.diferenca, r.pesoDeHoje, r.pedirCintura], [3, 73.5, -0.5, 73.3, true]);
  assert.equal(resumirPeso(depois, "2027-01-22").diferenca, null);
  assert.equal(resumirPeso([{ data: "2027-01-18", cintura_cm: 84 }], "2027-01-22").pedirCintura, false);
  assert.equal(resumirPeso([], "2027-01-22").media, null);
  assert.match(marcoDeHoje(ficha.marcos, "2027-03-04").texto, /pausa/);
  assert.equal(marcoDeHoje(ficha.marcos, "2027-02-01"), null);
});

test("sessão do plano novo leva o nome do treino novo; as antigas ficam como eram", () => {
  const titulo = (data, ...ids) => tituloDaSessao({ data, exercicioIds: ids, primeiroMusculo: porId.get(ids[0]).musculoPrimario, ficha });
  assert.match(titulo("2027-01-08", "elevacao_lateral_maquina", "supino_reto_maquina"), /^Treino C/);
  assert.match(titulo("2027-01-06", "supino_inclinado_halteres", "rosca_direta_barra_w", "triceps_pulley_corda"), /^Treino B/);
  assert.equal(titulo("2026-12-19", "agachamento_hack_maquina"), "Pernas + Impulsão");
});

test("cardio na terça, quarta e sexta: 20 min até 18/01 e 30 min depois, nunca em dia de vôlei", () => {
  const com = ficha.dias.filter((d) => d.cardio);
  assert.deepEqual(com.map((d) => d.diaDaSemana), [2, 3, 5]);
  for (const d of com) {
    assert.ok(!VOLEI.includes(d.diaDaSemana));
    assert.equal(cardioNaData(d.cardio, "2027-01-15").duracaoMin, 20);
    assert.equal(cardioNaData(d.cardio, "2027-01-19").duracaoMin, 30);
    assert.equal(cardioNaData(d.cardio, "2027-03-02").duracaoMin, 30);
  }
  assert.equal(cardioNaData(null, "2027-01-19"), null);
  assert.equal(cardioNaData({ duracaoMin: 15 }, "2027-01-19").duracaoMin, 15);
});

test("avisos de peso por data não se sobrepõem", () => {
  ficha.marcos.forEach((m, i) => {
    assert.ok(m.de <= m.ate);
    if (i) assert.ok(ficha.marcos[i - 1].ate < m.de);
  });
});
