// js/data/imagensNoah.js
//
// Imagem de exercício mandada pelo Noah. Ele grava em sync_records, mas não
// tem acesso de escrita ao bucket — e dar a chave do projeto (ou uma senha)
// a ele abriria muito mais do que isso. Então a imagem vem em texto numa
// linha "imagensNoah" (formato em docs/contrato-noah-treino.md) e quem sobe
// pro bucket é o app, com a sessão da própria pessoa.
import { getAll } from "./db.js";
import { getClient, getUsuario, isConfigured, listarImagensExercicio, subirArquivoDeImagem } from "./supabaseClient.js";

const STORE_SERVIDOR = "imagensNoah";
const TAMANHO_MAXIMO = 400 * 1024;

// Só WebP de verdade: confere a assinatura do arquivo, não o que o registro diz.
export function lerWebpBase64(texto) {
  if (typeof texto !== "string" || texto.length === 0) return { erro: "sem imagem" };
  if (texto.length > (TAMANHO_MAXIMO * 4) / 3 + 100) return { erro: "imagem maior que 400 KB" };
  let binario;
  try {
    binario = atob(texto.replace(/^data:image\/webp;base64,/, "").replace(/\s/g, ""));
  } catch {
    return { erro: "base64 inválido" };
  }
  if (binario.slice(0, 4) !== "RIFF" || binario.slice(8, 12) !== "WEBP") return { erro: "não é um arquivo WebP" };
  return { bytes: Uint8Array.from(binario, (c) => c.charCodeAt(0)) };
}

// Sobe as que ainda não estão no bucket. O nome do arquivo sai do updated_at
// da linha, então abrir o app de novo não sobe a mesma imagem outra vez.
export async function receberImagensNoah(db, deps = {}) {
  const {
    getClienteImpl = getClient, getUsuarioImpl = getUsuario, isConfiguredImpl = isConfigured,
    listarImpl = listarImagensExercicio, subirImpl = subirArquivoDeImagem,
  } = deps;
  if (!isConfiguredImpl()) return [];
  const client = await getClienteImpl();
  if (!client) return [];
  const usuario = await getUsuarioImpl();
  if (!usuario) return [];
  const linhasDaStore = (colunas) => client.from("sync_records").select(colunas)
    .eq("user_id", usuario.id).eq("store_name", STORE_SERVIDOR);

  // Primeiro só a lista (leve); a imagem em si, só a das que faltam.
  const { data: linhas, error } = await linhasDaStore("record_key,updated_at").eq("deleted", false);
  if (error) throw error;
  if (!linhas?.length) return [];

  const [arquivos, exercicios] = await Promise.all([listarImpl(), getAll(db, "exercicios")]);
  const noBucket = new Set(arquivos.map((a) => a.nome));
  const conhecidos = new Set(exercicios.map((e) => e.id));
  const recebidas = [];
  for (const { record_key: id, updated_at: quando } of linhas) {
    const nome = `${id}-${Date.parse(quando)}.webp`;
    if (!conhecidos.has(id) || noBucket.has(nome)) continue;
    const { data, error: erroDaLinha } = await linhasDaStore("data").eq("record_key", id);
    if (erroDaLinha) throw erroDaLinha;
    const { bytes, erro } = lerWebpBase64(data?.[0]?.data?.webpBase64);
    if (erro) {
      console.error(`Imagem do Noah ignorada (${id}): ${erro}`);
      continue;
    }
    await subirImpl(nome, new Blob([bytes], { type: "image/webp" }));
    recebidas.push(id);
  }
  return recebidas;
}
