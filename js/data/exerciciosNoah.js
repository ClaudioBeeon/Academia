// js/data/exerciciosNoah.js
//
// Exercícios novos que o Noah cadastra direto no servidor (store_name
// "exerciciosNoah", formato em docs/contrato-noah-treino.md). Baixa, confere
// e mistura na biblioteca do aparelho marcados com origem "noah". O catálogo
// do app sempre ganha: um id que já existe nele nunca é trocado.
import { get, put, del, getAllByIndex } from "./db.js";
import { getClient, getUsuario, isConfigured } from "./supabaseClient.js";
import { validarExercicioNoah } from "../engine/exercicioNoah.js";

const STORE_SERVIDOR = "exerciciosNoah";

// Devolve true se a biblioteca mudou.
export async function baixarExerciciosNoah(db, deps = {}) {
  const { getClienteImpl = getClient, getUsuarioImpl = getUsuario, isConfiguredImpl = isConfigured } = deps;
  if (!isConfiguredImpl()) return false;
  const client = await getClienteImpl();
  if (!client) return false;
  const usuario = await getUsuarioImpl();
  if (!usuario) return false;

  const { data: linhas, error } = await client.from("sync_records").select("record_key,data,deleted,updated_at")
    .eq("user_id", usuario.id).eq("store_name", STORE_SERVIDOR);
  if (error) throw error;

  let mudou = false;
  for (const linha of linhas ?? []) {
    const local = await get(db, "exercicios", linha.record_key);
    if (local && local.origem !== "noah") continue;
    if (linha.deleted) {
      // Já treinado: fica, senão o histórico perde o nome do exercício.
      if (!local || (await temSeries(db, linha.record_key))) continue;
      await del(db, "exercicios", linha.record_key);
      mudou = true;
      continue;
    }
    // Só regrava quando o Noah muda o registro — assim a observação e a
    // imagem que a pessoa ajustou na biblioteca não voltam a cada abertura.
    if (local?.versaoNoah === linha.updated_at) continue;
    const { exercicio, erro } = validarExercicioNoah(linha.record_key, linha.data);
    if (erro) {
      console.error(`Exercício do Noah ignorado (${linha.record_key}): ${erro}`);
      continue;
    }
    await put(db, "exercicios", {
      ...exercicio,
      versaoNoah: linha.updated_at,
      ...(local?.imagemUrl ? { imagemUrl: local.imagemUrl } : {}),
    });
    mudou = true;
  }
  return mudou;
}

async function temSeries(db, exercicioId) {
  return (await getAllByIndex(db, "historicoSeries", "exercicioId", exercicioId)).length > 0;
}
