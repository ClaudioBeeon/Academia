import { get, getAll, put } from "./db.js";
import { getFicha } from "./ficha.js";
import { estadoDaSequencia, determinarDiaDaSessao } from "../engine/sequenciaSemanal.js";

export async function getUltimoDiaRegistrado(db) {
  const salvo = await get(db, "config", "sequenciaSemanal");
  return salvo ?? null;
}

// manual: correção pela Config ("Dia do ciclo") — zera o ajuste do vôlei.
export async function registrarDiaDaSessao(db, dia, data, concluido = false, { manual = false } = {}) {
  const estado = manual
    ? { ponteiro: null, pernasDevidas: false }
    : estadoDaSequencia(await getUltimoDiaRegistrado(db), data, dia);
  return put(db, "config", { chave: "sequenciaSemanal", dia, data, concluido, ...estado });
}

// Dias de vôlei do perfil (0 = domingo … 6 = sábado).
export async function getDiasVolei(db) {
  const perfil = await get(db, "perfil", "1.0");
  return Array.isArray(perfil?.diasVolei) ? perfil.diasVolei : [];
}

export async function salvarDiasVolei(db, dias) {
  const perfil = await get(db, "perfil", "1.0");
  if (!perfil) return;
  await put(db, "perfil", { ...perfil, diasVolei: [...new Set(dias)].sort() });
}

export async function determinarDiaDeHoje(db, hoje) {
  return determinarDiaDaSessao(await getUltimoDiaRegistrado(db), hoje, {
    diasVolei: await getDiasVolei(db), ficha: await getFicha(db), todasAsSeries: await getAll(db, "historicoSeries"),
  });
}

// Treino que está sendo feito hoje (aparelho): é o que deixa a Início mostrar
// "Continuar treino", inclusive de um dia aberto fora da rotação.
export async function getTreinoAberto(db) {
  return (await get(db, "config", "treinoAberto")) ?? null;
}

export function salvarTreinoAberto(db, data, dia, finalizado = false) {
  return put(db, "config", { chave: "treinoAberto", data, dia, finalizado });
}

// Versão curta do treino, escolhida só pra hoje.
export async function getVersaoCurta(db, hoje) {
  return (await get(db, "config", "versaoCurta"))?.data === hoje;
}

export function definirVersaoCurta(db, hoje, usar) {
  return put(db, "config", { chave: "versaoCurta", data: usar ? hoje : null });
}

// Pernas feitas fora da rotação quitam a pendência, sem mexer no resto.
export async function quitarPernasDevidas(db) {
  const salvo = await getUltimoDiaRegistrado(db);
  if (salvo?.pernasDevidas) await put(db, "config", { ...salvo, pernasDevidas: false });
}
