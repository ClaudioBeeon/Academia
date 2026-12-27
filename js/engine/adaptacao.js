// js/engine/adaptacao.js
//
// Adaptação do treino de um dia, escrita pelo Noah no servidor (formato em
// docs/contrato-noah-treino.md). Motor puro: valida o registro, decide qual
// versão vale agora e monta a lista de exercícios. A ficha nunca é alterada.

const SERIES_MAX = 8;
const REPS_MAX = 100;
const CARGA_MAX = 500;

const inteiroEntre = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

// Devolve { adaptacao } ou { erro } — erro em português, pra aparecer na tela
// (adaptação ignorada em silêncio foi justamente o problema de origem).
export function validarAdaptacao(registro, todosExercicios) {
  if (!registro || !Array.isArray(registro.exercicios) || registro.exercicios.length === 0) {
    return { erro: "veio sem lista de exercícios" };
  }
  const conhecidos = new Set(todosExercicios.map((e) => e.id));
  const ignorados = [];
  const vistos = new Set();
  const exercicios = [];
  for (const item of registro.exercicios) {
    const id = item?.exercicioId;
    const valido = conhecidos.has(id) && !vistos.has(id)
      && inteiroEntre(item.series, 1, SERIES_MAX)
      && inteiroEntre(item.repsMin, 1, REPS_MAX)
      && inteiroEntre(item.repsMax, item.repsMin, REPS_MAX)
      && (item.cargaKg == null || (typeof item.cargaKg === "number" && item.cargaKg >= 0 && item.cargaKg <= CARGA_MAX));
    if (!valido) { ignorados.push(String(id ?? "?")); continue; }
    vistos.add(id);
    exercicios.push(item);
  }
  if (exercicios.length === 0) return { erro: `nenhum exercício válido (${ignorados.join(", ")})` };
  return {
    adaptacao: {
      versaoId: String(registro.atualizadaEm ?? ""),
      motivo: String(registro.motivo ?? "").slice(0, 200) || "treino adaptado",
      diaFicha: inteiroEntre(registro.diaFicha, 1, 7) ? registro.diaFicha : null,
      semCardio: registro.semCardio === true,
      exercicios,
      ignorados,
    },
  };
}

// Qual versão vale agora.
// - Sem série registrada hoje: a mais nova recebida, a não ser que a pessoa
//   tenha escolhido a ficha normal pra essa mesma versão.
// - Com série registrada: fica a que já estava; versão nova só vira aviso
//   (`novidade`) e só entra se a pessoa tocar em aplicar.
export function resolverAdaptacao({ recebida = null, fixada = null, temSeriesHoje = false }) {
  const recusada = fixada?.recusada ?? null;
  if (!temSeriesHoje) {
    const ativa = recebida && recebida.versaoId !== recusada ? recebida : null;
    return { ativa, vista: recebida?.versaoId ?? null, recusada, novidade: null };
  }
  const ativa = fixada?.ativa ?? null;
  const vista = fixada?.vista ?? null;
  const novidade = recebida && recebida.versaoId !== vista ? recebida : null;
  return { ativa, vista, recusada, novidade };
}

// Exercícios do dia adaptado, na ordem do Noah. Exercício já completo fica
// como estava; o que tem série e não está na adaptação entra no fim.
export function aplicarAdaptacao({ exerciciosBase, todosExercicios, adaptacao, ficha = null, seriesFeitas = new Map() }) {
  const porId = new Map(todosExercicios.map((e) => [e.id, e]));
  const daFicha = new Map((ficha?.dias ?? []).flatMap((d) => d.exercicios).map((p) => [p.exercicioId, p]));
  const baseIds = new Map(exerciciosBase.map((e) => [e.id, e]));

  const lista = adaptacao
    ? adaptacao.exercicios.map((item) => {
      const exercicio = porId.get(item.exercicioId);
      const original = baseIds.get(item.exercicioId);
      if (original && (seriesFeitas.get(item.exercicioId) ?? 0) >= (original.seriesAlvo ?? 3)) {
        return { ...original, mantidoDaFicha: true };
      }
      const { corte, opcional, ...heranca } = baseIds.get(item.exercicioId)?.prescricao ?? daFicha.get(item.exercicioId) ?? exercicio.prescricaoPadrao ?? {};
      return {
        ...exercicio,
        seriesAlvo: item.series,
        prescricao: {
          ...heranca,
          exercicioId: item.exercicioId,
          series: item.series,
          repeticoes: { min: item.repsMin, max: item.repsMax },
          rirAlvo: item.rirAlvo ?? 3,
          falhaNaUltimaSerie: false,
          adaptadoNoah: true,
          cargaAdaptada: item.cargaKg ?? null,
          notaNoah: item.nota ?? adaptacao.motivo,
        },
      };
    })
    : [...exerciciosBase];

  const presentes = new Set(lista.map((e) => e.id));
  for (const id of seriesFeitas.keys()) {
    if (presentes.has(id) || !porId.has(id)) continue;
    lista.push({ ...(baseIds.get(id) ?? porId.get(id)), mantidoDaFicha: true });
  }
  return lista;
}

// Quantas séries de trabalho cada exercício já tem.
export function contarSeriesPorExercicio(series) {
  const contagem = new Map();
  for (const s of series) {
    if (s.tipoSerie && s.tipoSerie !== "normal") continue;
    contagem.set(s.exercicioId, (contagem.get(s.exercicioId) ?? 0) + 1);
  }
  return contagem;
}
