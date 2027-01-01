// js/engine/sequenciaSemanal.js
//
// Duas formas de escolher o treino de hoje:
// - Agenda (ficha de 2027): cada dia da ficha tem `diaDaSemana`. Vale o
//   calendário: terça é o A, quarta o B... e dia sem treino é folga.
// - Rodízio (fichas sem `diaDaSemana`): o próximo da fila, com pernas
//   desviando do vôlei. É o resto deste arquivo.
//
// Sequência padrão de 5 dias. Os exercícios de cada dia vêm da ficha prescrita
// (data/ficha.json); esta lista fixa os títulos e a frequência por músculo,
// e é o fallback do gerador pros dias que a ficha não cobrir.
//
// Estrutura revisada pela auditoria de 2026-08-23:
// - Dia 1 deixou de ser "Peito + Tríceps" (3 exercícios, nenhum trabalho de
//   puxar) e passou a carregar costas e deltoide posterior. Era o dia mais
//   vazio da semana e virou o principal dia de correção postural.
// - Deltoide posterior virou músculo próprio, separado de "ombro": ele tinha
//   zero séries no programa antigo e é o alvo direto da queixa de ombros e
//   pescoço pra frente.
// - O desenvolvimento de ombro saiu: é press, reforça o deltoide anterior já
//   dominante, e o anterior já recebe trabalho indireto de todo supino.
// Peito segue 3x por ciclo, um ângulo por dia (inclinado/horizontal/alongado),
// sempre no primeiro exercício da sessão.
// Revisão de 2026-09-24: o deltoide posterior saiu do dia 2 (face pull em
// dias seguidos) e o crucifixo inverso foi do dia 1 pro dia 3 — deltoide
// posterior agora nos dias 1 e 3, com 48 h entre eles.

export const DIAS_SEQUENCIA = [
  { numero: 1, titulo: "Peito (inclinado) + Costas + Deltoide posterior + Tríceps", musculos: ["peito", "costas", "deltoide_posterior", "triceps"] },
  { numero: 2, titulo: "Costas + Bíceps", musculos: ["costas", "biceps"] },
  { numero: 3, titulo: "Peito (horizontal) + Ombros + Tríceps + Abdômen", musculos: ["peito", "ombro", "deltoide_posterior", "triceps", "abdomen"] },
  { numero: 4, titulo: "Pernas + Impulsão", musculos: ["quadriceps", "posterior_coxa", "gluteo", "panturrilha"] },
  { numero: 5, titulo: "Peito (alongado) + Bíceps + Ombro + Antebraço", musculos: ["peito", "biceps", "ombro", "antebraco"] },
];

// Dias da ficha em uso. Sem ficha, a sequência padrão.
export function diasDaFicha(ficha) {
  if (!ficha?.dias?.length) return DIAS_SEQUENCIA;
  return ficha.dias.map((d) => ({
    ...d,
    titulo: d.titulo ?? DIAS_SEQUENCIA.find((p) => p.numero === d.numero)?.titulo ?? `Dia ${d.numero}`,
    musculos: d.musculos ?? DIAS_SEQUENCIA.find((p) => p.numero === d.numero)?.musculos ?? [],
  }));
}

export function obterDiaPorNumero(numero, ficha = null) {
  const dias = diasDaFicha(ficha);
  return dias.find((d) => d.numero === numero) ?? dias[0];
}

export function obterMusculosDoDia(numero) {
  return obterDiaPorNumero(numero).musculos;
}

export function proximoDia(numeroAtual) {
  return (numeroAtual % DIAS_SEQUENCIA.length) + 1;
}

// Dias de vôlei (perfil.diasVolei, 0 = domingo … 6 = sábado). Pernas nunca
// cai no dia do jogo nem na véspera: salto e coxa cansados atrapalham o jogo
// e aumentam o risco de torção. Quando a vez de pernas cai num desses dias,
// o app passa pro treino seguinte e pernas fica "devida" até o próximo dia
// livre; depois dela a rotação continua de onde estava (campo ponteiro).
export const DIA_PERNAS = 4;

function diaDaSemana(dataISO) {
  return new Date(`${dataISO}T12:00:00`).getDay();
}

export function ehDiaDeVolei(hoje, diasVolei = []) {
  return diasVolei.includes(diaDaSemana(hoje));
}

export function pernasRestritas(hoje, diasVolei = []) {
  if (!diasVolei?.length) return false;
  const semana = diaDaSemana(hoje);
  return diasVolei.includes(semana) || diasVolei.includes((semana + 1) % 7);
}

export function temAgenda(ficha) {
  return Boolean(ficha?.dias?.length) && ficha.dias.every((d) => Number.isInteger(d.diaDaSemana));
}

function somarDias(dataISO, dias) {
  const d = new Date(`${dataISO}T12:00:00`);
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const ehTreino = (s) => s.tipoSerie !== "aquecimento";

// O que a agenda manda hoje: { dia, folga, data, recuperando }.
// - Dia marcado na ficha: é ele.
// - Dia sem treino, mas a ficha deixa repor o de ontem nele (`recuperarEm`)
//   e ontem não teve série: o de ontem.
// - Senão, folga, e `dia`/`data` são os do próximo treino.
// Antes de `inicioPlano` é tudo folga: o plano ainda não começou.
export function agendaDeHoje(ficha, hoje, todasAsSeries = []) {
  const inicio = ficha.inicioPlano ?? "";
  const marcado = (data) => (data < inicio ? null : ficha.dias.find((d) => d.diaDaSemana === diaDaSemana(data)) ?? null);

  const deHoje = marcado(hoje);
  if (deHoje) return { dia: deHoje.numero, folga: false, data: hoje, recuperando: false };

  const ontem = somarDias(hoje, -1);
  const deOntem = marcado(ontem);
  if (deOntem?.recuperarEm?.includes(diaDaSemana(hoje)) && !todasAsSeries.some((s) => s.data === ontem && ehTreino(s))) {
    return { dia: deOntem.numero, folga: false, data: hoje, recuperando: true };
  }

  let data = hoje < inicio ? inicio : somarDias(hoje, 1);
  while (!marcado(data)) data = somarDias(data, 1);
  return { dia: marcado(data).numero, folga: true, data, recuperando: false };
}

// Exercício de peito de um dia forte perdido (`reporSeFaltar` na ficha), pra
// entrar no começo do treino de hoje. Nada se: o treino de hoje já é um dia
// forte, hoje é folga, ou o músculo já foi treinado de lá pra cá.
export function exercicioParaRepor({ ficha, hoje, numeroDoDia, todasAsSeries = [], musculoDe }) {
  if (!temAgenda(ficha)) return null;
  const agenda = agendaDeHoje(ficha, hoje, todasAsSeries);
  if (agenda.folga || agenda.dia !== numeroDoDia) return null;
  if (ficha.dias.find((d) => d.numero === numeroDoDia)?.reporSeFaltar) return null;

  for (let atras = 1; atras < 7; atras++) {
    const data = somarDias(hoje, -atras);
    if (data < (ficha.inicioPlano ?? "")) return null;
    const perdido = ficha.dias.find((d) => d.diaDaSemana === diaDaSemana(data) && d.reporSeFaltar);
    if (!perdido) continue;
    const musculo = musculoDe(perdido.reporSeFaltar);
    const treinou = todasAsSeries.some((s) => s.data >= data && s.data < hoje && ehTreino(s) && musculoDe(s.exercicioId) === musculo);
    if (treinou) return null;
    return { dia: perdido, prescricao: perdido.exercicios.find((e) => e.exercicioId === perdido.reporSeFaltar) };
  }
  return null;
}

// Próximo dia pela rotação normal, sem o ajuste do vôlei.
export function proximoNaRotacao(ultimoRegistro) {
  if (!ultimoRegistro) return 1;
  return proximoDia(ultimoRegistro.ponteiro ?? ultimoRegistro.dia);
}

export function determinarDiaDaSessao(ultimoRegistro, hoje, { diasVolei = [], ficha = null, todasAsSeries = [] } = {}) {
  if (temAgenda(ficha)) {
    // O dia já aberto (ou corrigido na Config) vale até a data virar.
    if (ultimoRegistro?.data === hoje && ficha.dias.some((d) => d.numero === ultimoRegistro.dia)) return ultimoRegistro.dia;
    return agendaDeHoje(ficha, hoje, todasAsSeries).dia;
  }
  if (!ultimoRegistro) return 1;
  // "concluido" não avança o dia sozinho — o hero card e o card de cardio
  // da Home usam esse dia pra decidir o que mostrar como "hoje", e ambos
  // têm que continuar corretos (cardio ainda pendente incluído) até a
  // virada real de data, mesmo depois do usuário terminar os exercícios.
  if (ultimoRegistro.data === hoje) return ultimoRegistro.dia;
  const proximo = proximoNaRotacao(ultimoRegistro);
  const restrito = pernasRestritas(hoje, diasVolei);
  if (ultimoRegistro.pernasDevidas && !restrito) return DIA_PERNAS;
  if (proximo === DIA_PERNAS && restrito) return proximoDia(DIA_PERNAS);
  return proximo;
}

// O que gravar junto com o dia feito: de onde a rotação continua e se
// pernas ficou devendo. No mesmo dia, mantém o que já estava gravado.
export function estadoDaSequencia(ultimoRegistro, hoje, diaFeito) {
  if (ultimoRegistro?.data === hoje) {
    return { ponteiro: ultimoRegistro.ponteiro ?? null, pernasDevidas: ultimoRegistro.pernasDevidas ?? false };
  }
  const proximo = proximoNaRotacao(ultimoRegistro);
  if (diaFeito === DIA_PERNAS && proximo !== DIA_PERNAS) {
    return { ponteiro: ultimoRegistro?.ponteiro ?? ultimoRegistro?.dia ?? null, pernasDevidas: false };
  }
  if (diaFeito === DIA_PERNAS) return { ponteiro: null, pernasDevidas: false };
  if (proximo === DIA_PERNAS) return { ponteiro: null, pernasDevidas: true };
  return { ponteiro: null, pernasDevidas: ultimoRegistro?.pernasDevidas ?? false };
}

// Qual treino da ficha foi feito numa sessão: o que tem mais exercícios em
// comum. Sessão de antes da ficha atual fica com o título antigo.
export function tituloDaSessao({ data, exercicioIds, primeiroMusculo, ficha }) {
  if (temAgenda(ficha) && data >= (ficha.inicioPlano ?? "")) {
    const feitos = new Set(exercicioIds);
    const comuns = (d) => d.exercicios.filter((e) => feitos.has(e.exercicioId)).length;
    const melhor = [...ficha.dias].sort((a, b) => comuns(b) - comuns(a))[0];
    return comuns(melhor) > 0 ? melhor.titulo : null;
  }
  return obterDiaPeloMusculo(primeiroMusculo)?.titulo ?? null;
}

export function obterDiaPeloMusculo(musculo) {
  return DIAS_SEQUENCIA.find((d) => d.musculos.includes(musculo)) ?? null;
}
