// js/data/adaptacoes.js
//
// Adaptações do dia escritas pelo Noah direto no servidor. Só descem pro
// aparelho (fora da sincronização de saída) e ficam guardadas pra abrir o
// treino adaptado sem internet. A versão que a pessoa está usando hoje fica
// em "config", separada da recebida — ver js/engine/adaptacao.js.
import { get, put, del, getAll } from "./db.js";
import { getClient, getUsuario, isConfigured } from "./supabaseClient.js";
import { validarAdaptacao, resolverAdaptacao } from "../engine/adaptacao.js";

const STORE = "adaptacoesTreino";
const CHAVE_FIXADA = "adaptacaoDoDia";

// Traz as de hoje em diante. Devolve true se algo mudou no aparelho.
export async function baixarAdaptacoes(db, hoje, deps = {}) {
  const { getClienteImpl = getClient, getUsuarioImpl = getUsuario, isConfiguredImpl = isConfigured } = deps;
  if (!isConfiguredImpl()) return false;
  const client = await getClienteImpl();
  if (!client) return false;
  const usuario = await getUsuarioImpl();
  if (!usuario) return false;

  const { data: linhas, error } = await client.from("sync_records").select("record_key,data,deleted,updated_at")
    .eq("user_id", usuario.id).eq("store_name", STORE).gte("record_key", hoje);
  if (error) throw error;

  let mudou = false;
  for (const linha of linhas ?? []) {
    const local = await get(db, STORE, linha.record_key);
    if (linha.deleted) {
      if (local) { await del(db, STORE, linha.record_key); mudou = true; }
      continue;
    }
    const registro = { ...linha.data, data: linha.record_key };
    registro.atualizadaEm = registro.atualizadaEm ?? linha.updated_at;
    if (JSON.stringify(local) !== JSON.stringify(registro)) mudou = true;
    await put(db, STORE, registro);
  }
  return mudou;
}

// Lê a recebida e a fixada de hoje. Com `gravar`, fixa o resultado (a tela do
// treino); sem, só consulta (card da Início).
export async function obterAdaptacaoDoDia(db, hoje, { todosExercicios, temSeriesHoje, gravar = false }) {
  const [registro, config] = await Promise.all([get(db, STORE, hoje), get(db, "config", CHAVE_FIXADA)]);
  const fixada = config?.valor?.data === hoje ? config.valor : null;
  const { adaptacao: recebida = null, erro = null } = registro ? validarAdaptacao(registro, todosExercicios) : {};
  const estado = resolverAdaptacao({ recebida, fixada, temSeriesHoje });
  if (gravar && (registro || fixada)) {
    const { ativa, vista, recusada } = estado;
    await put(db, "config", { chave: CHAVE_FIXADA, valor: { data: hoje, ativa, vista, recusada } });
  }
  return { ...estado, recebida, erro };
}

// Os dois toques da pessoa: usar a versão recebida, ou voltar pra ficha.
export async function escolherAdaptacao(db, hoje, recebida, usar) {
  await put(db, "config", {
    chave: CHAVE_FIXADA,
    valor: { data: hoje, ativa: usar ? recebida : null, vista: recebida?.versaoId ?? null, recusada: usar ? null : recebida?.versaoId ?? null },
  });
}
