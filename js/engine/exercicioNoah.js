// js/engine/exercicioNoah.js
//
// Exercício novo cadastrado pelo Noah no servidor (formato em
// docs/contrato-noah-treino.md). Motor puro: confere o registro e devolve só
// os campos conhecidos, já no formato do catálogo. O texto vem de fora do
// app, então nada de HTML e nada de URL de imagem (imagem só pelo bucket).

const MUSCULOS = new Set([
  "peito", "costas", "ombro_anterior", "ombro", "deltoide_posterior", "biceps", "triceps", "antebraco",
  "quadriceps", "posterior_coxa", "gluteo", "panturrilha", "abdomen",
]);
const TIPOS = new Set(["composto_pesado", "composto_moderado", "maquina", "isolador", "potencia"]);
const EQUIPAMENTOS = new Set(["halteres", "barra", "maquina", "cabos_polias", "peso_corporal"]);
const ID_VALIDO = /^[a-z0-9]+(_[a-z0-9]+)*$/;

const numeroEntre = (v, min, max) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const inteiroEntre = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const textoLimpo = (v, max) => (typeof v === "string" ? v.replace(/[<>]/g, "").trim().slice(0, max) : "");

function lerCargaSugerida(c) {
  if (!c || !numeroEntre(c.kg, 0, 500)) return null;
  return { kg: c.kg, texto: textoLimpo(c.texto, 300) };
}

function lerPrescricaoPadrao(p, tipo) {
  if (!p || !inteiroEntre(p.series, 1, 8) || !inteiroEntre(p.repsMin, 1, 100) || !inteiroEntre(p.repsMax, p.repsMin, 100)) return null;
  return {
    series: p.series,
    repeticoes: { min: p.repsMin, max: p.repsMax },
    rirAlvo: numeroEntre(p.rirAlvo, 0, 5) ? p.rirAlvo : 3,
    descansoSegundos: inteiroEntre(p.descansoSegundos, 15, 600) ? p.descansoSegundos : 90,
    falhaNaUltimaSerie: false,
    ...(textoLimpo(p.tempo, 80) ? { tempo: textoLimpo(p.tempo, 80) } : {}),
    ...(tipo === "potencia" ? { potencia: true } : {}),
  };
}

// Devolve { exercicio } ou { erro } (em português).
export function validarExercicioNoah(id, dados) {
  if (typeof id !== "string" || id.length > 60 || !ID_VALIDO.test(id)) return { erro: "id inválido" };
  const nome = textoLimpo(dados?.nome, 80);
  if (nome.length < 3) return { erro: "sem nome" };
  if (!MUSCULOS.has(dados.musculoPrimario)) return { erro: "musculoPrimario desconhecido" };
  if (!TIPOS.has(dados.tipo)) return { erro: "tipo desconhecido" };
  if (!EQUIPAMENTOS.has(dados.equipamento)) return { erro: "equipamento desconhecido" };
  if (!numeroEntre(dados.incrementoMinimo_kg, 0, 20)) return { erro: "incrementoMinimo_kg fora de 0 a 20" };

  const cargaSugerida = lerCargaSugerida(dados.cargaSugerida);
  const prescricaoPadrao = lerPrescricaoPadrao(dados.prescricaoPadrao, dados.tipo);
  return {
    exercicio: {
      id,
      nome,
      musculoPrimario: dados.musculoPrimario,
      musculosSecundarios: (Array.isArray(dados.musculosSecundarios) ? dados.musculosSecundarios : [])
        .filter((m) => MUSCULOS.has(m?.musculo) && numeroEntre(m.contribuicao, 0, 1))
        .map(({ musculo, contribuicao }) => ({ musculo, contribuicao })),
      tipo: dados.tipo,
      equipamento: dados.equipamento,
      cargaAlongada: dados.cargaAlongada === true,
      incrementoMinimo_kg: dados.incrementoMinimo_kg,
      // Salto não conta como volume de hipertrofia, igual aos do catálogo.
      ...(dados.tipo === "potencia" ? { fatorVolume: 0 } : {}),
      observacoesExecucao: textoLimpo(dados.observacoesExecucao, 600),
      ...(cargaSugerida ? { cargaSugerida } : {}),
      ...(prescricaoPadrao ? { prescricaoPadrao } : {}),
      origem: "noah",
    },
  };
}
