// js/engine/pesoSemana.js
//
// Peso da semana: o número de um dia só engana (água, sal, comida na
// barriga), então o que vale é a média dos últimos 7 dias comparada com a dos
// 7 anteriores. Motor puro; a tela é js/screens/cardPeso.js.

const MINIMO_PARA_COMPARAR = 3;

function diasAtras(dataISO, hojeISO) {
  return Math.round((new Date(`${hojeISO}T12:00:00`) - new Date(`${dataISO}T12:00:00`)) / 86400000);
}

function media(valores) {
  return valores.length ? Math.round((valores.reduce((s, v) => s + v, 0) / valores.length) * 10) / 10 : null;
}

export function resumirPeso(medidas, hoje) {
  // Um peso por dia: se pesou duas vezes, vale o último registro.
  const porData = new Map();
  for (const m of medidas) if (m.peso_kg != null && m.data <= hoje) porData.set(m.data, m.peso_kg);
  const entre = (de, ate) => [...porData].filter(([d]) => diasAtras(d, hoje) >= de && diasAtras(d, hoje) <= ate).map(([, peso]) => peso);
  const estaSemana = entre(0, 6);
  const anterior = entre(7, 13);
  const comparavel = estaSemana.length >= MINIMO_PARA_COMPARAR && anterior.length >= MINIMO_PARA_COMPARAR;
  const datasCintura = medidas.filter((m) => m.cintura_cm != null && m.data <= hoje).map((m) => m.data).sort();
  return {
    manhas: estaSemana.length,
    media: media(estaSemana),
    diferenca: comparavel ? Math.round((media(estaSemana) - media(anterior)) * 10) / 10 : null,
    pesoDeHoje: porData.get(hoje) ?? null,
    pedirCintura: datasCintura.length === 0 || diasAtras(datasCintura.at(-1), hoje) >= 7,
  };
}

// Marco do plano que vale hoje (medir, revisão, pausa da dieta), se houver.
export function marcoDeHoje(marcos, hoje) {
  return (marcos ?? []).find((m) => hoje >= m.de && hoje <= m.ate) ?? null;
}
