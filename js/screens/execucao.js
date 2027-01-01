// js/screens/execucao.js
import { registrarSerie, getSeriesDoExercicioNaData, getHistoricoCompletoDoExercicio, atualizarSerie, excluirSerie } from "../data/historico.js";
import { getNotaExercicio, salvarNotaExercicio, getUltimaNotaAnterior } from "../data/notasExercicio.js";
import { sugerirSubstitutos } from "../engine/substituicao.js";
import { sugerirProximaCarga, cargaInicialSugerida, cargaDePartidaDoPlano } from "../engine/progressao.js";
import { validarRir } from "../engine/rir.js";
import { perguntarResultadoSerie, perguntarExercicioInteiro, perguntarEdicaoSerie, perguntarMiniSerie } from "./resultadoSerie.js";
import { ehSerieDeTrabalho, ehSerieExtra } from "../engine/volume.js";
import { ativarAutoResize } from "../lib/autoResizeTextarea.js";
import { confirmarAcao } from "./confirmarAcao.js";
import { animarSpring } from "../lib/spring.js";
import { calcularAnilhas } from "../engine/anilhas.js";
import { gerarEscadaAquecimento, gerarAquecimentoComposto, precisaDeAquecimento } from "../engine/aquecimento.js";
import { detectarPRs } from "../engine/recordes.js";
import { criarCronometro } from "./timer.js";
import { montarTelaSerieCheia } from "./telaSerieCheia.js";
import { abrirEditorCadencia } from "./editorCadencia.js";
import { cadenciaDoExercicio, textoDaCadencia, ritmoEmPalavras } from "../engine/cadencia.js";
import { getAjusteCadencia, salvarAjusteCadencia, limparAjusteCadencia } from "../data/ajustesCadencia.js";
import { animarDetails } from "../lib/detailsAnimado.js";
import { abrirSubstituirExercicio } from "./substituirExercicio.js";
import { montarTelaHistorico } from "./historico.js";
import { montarCaixaPerguntaIA } from "./caixaPerguntaIA.js";
import { responderPerguntaExercicio } from "../ai/gemini.js";
import { getPerguntaIAExercicio, salvarPerguntaIAExercicio } from "../data/perguntasIA.js";
import { diasDaFicha } from "../engine/sequenciaSemanal.js";
import { registrarDiaDaSessao, determinarDiaDeHoje } from "../data/sequenciaSemanal.js";
import { montarRelogioSessao } from "../lib/relogioSessao.js";
import { abrirMenuExercicio, abrirVisorExercicio, abrirPersonalExercicio } from "./folhasExercicio.js";
import { montarOrientacaoPersonal, recadoValido } from "../engine/personal.js";
import { getRecadoPersonal } from "../data/recadosPersonal.js";

const CONFIG_PADRAO = { repsMin: 8, repsMax: 12, rirAlvo: 2, descansoSegundos: 90 };
const TOTAL_SERIES_ALVO_PADRAO = 3;
const INCREMENTO_CARGA_PADRAO_KG = 1;
const DESCANSO_APOS_AQUECIMENTO_SEGUNDOS = 60;

const ICONE_RELOGIO = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="9"/></svg>`;

// A prescrição da ficha vence o padrão por tipo de exercício: é o que permite
// a cadeira extensora pedir RIR 0 e o stiff pedir RIR 3, sendo os dois
// exercícios de perna. Sem ficha, cai no padrão do protocolo como antes.
function obterConfigExercicio(protocolo, exercicio) {
  const prescricao = exercicio.prescricao;
  if (prescricao?.repeticoes) {
    return {
      repsMin: prescricao.repeticoes.min,
      repsMax: prescricao.repeticoes.max,
      rirAlvo: prescricao.rirAlvo ?? 2,
      descansoSegundos: prescricao.descansoSegundos ?? 90,
    };
  }
  const config = protocolo?.tiposDeExercicio?.[exercicio.tipo];
  if (!config) return CONFIG_PADRAO;
  return {
    repsMin: config.faixaRepeticoes.min,
    repsMax: config.faixaRepeticoes.max,
    rirAlvo: (config.rirAlvo.min + config.rirAlvo.max) / 2,
    descansoSegundos: config.descansoSegundos.min,
  };
}

// Histórico do exercício (mais recente primeiro) agrupado por data, sem o
// dia de hoje — é o formato que js/engine/progressao.js espera.
function agruparSessoesAnteriores(historico, hoje) {
  const porData = new Map();
  for (const serie of historico) {
    if (serie.data >= hoje) continue;
    if (!porData.has(serie.data)) porData.set(serie.data, []);
    porData.get(serie.data).push(serie);
  }
  return [...porData.keys()]
    .sort((a, b) => b.localeCompare(a))
    .map((data) => ({ data, series: porData.get(data).sort((a, b) => (a.serieNumero ?? 0) - (b.serieNumero ?? 0)) }));
}

function formatarDataCurta(dataISO) {
  const [, mes, dia] = dataISO.split("-");
  return `${dia}/${mes}`;
}

function formatarNumero(valor) {
  if (valor == null) return "—";
  return Number.isInteger(valor) ? String(valor) : valor.toFixed(1).replace(/\.0$/, "");
}

function arredondarIncremento(valor, passo) {
  if (!(passo > 0)) return Math.round(valor * 2) / 2;
  return Math.round(valor / passo) * passo;
}

function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Discos visuais das anilhas por lado da barra — antes só existia como
// texto ("20 + 10 + 5 kg"), obrigando a converter número em imagem mental
// no meio do treino. Tamanho do disco escala com o peso (mesma lógica
// visual de anilha de academia de verdade: mais pesada, mais larga).
function montarVisualAnilhas(anilhasPorLado, pesoBarra) {
  const wrap = document.createElement("div");
  wrap.className = "anilhas-visual-linha";

  const barraEl = document.createElement("div");
  barraEl.className = "anilha-barra-rotulo";
  barraEl.textContent = `${formatarNumero(pesoBarra)}`;
  wrap.appendChild(barraEl);

  if (anilhasPorLado.length === 0) {
    const vazio = document.createElement("div");
    vazio.className = "anilha-disco-vazio";
    vazio.textContent = "só a barra";
    wrap.appendChild(vazio);
    return wrap;
  }

  for (const peso of anilhasPorLado) {
    const disco = document.createElement("div");
    disco.className = "anilha-disco";
    const tamanho = Math.max(30, Math.min(58, 22 + peso * 1.3));
    disco.style.width = `${tamanho}px`;
    disco.style.height = `${tamanho}px`;
    disco.textContent = formatarNumero(peso);
    wrap.appendChild(disco);
  }
  return wrap;
}

export async function montarTelaExecucao(db, contexto, callbacks) {
  const { exercicio, indice, total, todosExercicios, idsExerciciosHoje = [], protocolo, equipamento, hoje, mostrarExplicacaoAberta, semanaDoBloco = null, descansoInicialSegundos = 0, outrosExerciciosHoje = [], inicioSessaoTs = null, diaAdaptado = false, ficha = null } = contexto;
  // Marca a série como leve de propósito: fica no histórico, mas fora da
  // progressão e dos alertas.
  const marcaAdaptado = diaAdaptado && !exercicio.mantidoDaFicha ? { adaptado: true } : {};
  const { onFechar, onProximoExercicio, onSerieRegistrada, onPrsDetectados, onExercicioSubstituido, onExercicioAdiado, onExercicioPulado, onMinimizarSessao, onIrParaExercicio, onCriarSuperset, onDesfazerSuperset } = callbacks;

  const cfg = obterConfigExercicio(protocolo, exercicio);
  const totalSeriesAlvo = exercicio.seriesAlvo ?? TOTAL_SERIES_ALVO_PADRAO;
  const incrementoCarga = exercicio.incrementoMinimo_kg ?? INCREMENTO_CARGA_PADRAO_KG;
  let cronometroAtivo = null;
  let wakeLockAtivo = null;
  let numeroEmAndamento = null;
  let inicioTrabalhoTs = null;
  let intervalTrabalho = null;
  // Séries de aquecimento ficam à parte: não ocupam número de série, não
  // entram na progressão nem nos recordes (auditoria 2026-09-24).
  const todasHoje = await getSeriesDoExercicioNaData(db, exercicio.id, hoje);
  // Numeração e linha do tempo só com séries de trabalho; as mini-séries
  // de drop-set/rest-pause aparecem como "+drop"/"+rp" na série de origem.
  const seriesHoje = todasHoje.filter(ehSerieDeTrabalho);
  const extrasHoje = todasHoje.filter(ehSerieExtra);
  const historicoCompleto = await getHistoricoCompletoDoExercicio(db, exercicio.id);
  const sessoesAnteriores = agruparSessoesAnteriores(historicoCompleto, hoje);

  // "Última vez": séries de trabalho da sessão anterior mais recente, pra
  // mostrar série a série o que foi feito (ex.: 30×12 · 30×12 · 30×11).
  const ultimaSessao = sessoesAnteriores
    .map((sessao) => ({ data: sessao.data, series: sessao.series.filter((x) => x.tipoSerie !== "aquecimento") }))
    .find((sessao) => sessao.series.length > 0) ?? null;
  const ultimaPorNumero = new Map((ultimaSessao?.series ?? []).map((x) => [x.serieNumero, x]));
  const [notaDeHoje, ultimaNota, recadoPersonal] = await Promise.all([
    getNotaExercicio(db, exercicio.id, hoje),
    getUltimaNotaAnterior(db, exercicio.id, hoje),
    getRecadoPersonal(db, exercicio.id).catch(() => null),
  ]);

  // Dupla progressão (js/engine/progressao.js): carga base = maior carga de
  // trabalho da última sessão; sobe quando todas as séries bateram o topo
  // da faixa. Substitui a regressão antiga, que virava a média das últimas
  // 5 séries e puxava a carga pra baixo.
  const sugestao = sugerirProximaCarga({
    historicoSessoes: sessoesAnteriores,
    faixaMin: cfg.repsMin,
    faixaMax: cfg.repsMax,
    rirAlvo: cfg.rirAlvo,
    incremento: incrementoCarga,
  });

  // Sessões feitas em treino adaptado não contam pra carga nem pro recado.
  const sessoesNormais = sessoesAnteriores.filter((s) => s.series.some((x) => !x.adaptado));

  // Exercício de potência (salto): não segue a dupla progressão de carga —
  // o objetivo é velocidade e altura máximas com carga leve. Mantém a
  // carga da última vez e o motivo explica o critério.
  if (exercicio.prescricao?.potencia) {
    const ultimaCarga = sessoesNormais[0]?.series.filter((s) => s.tipoSerie !== "aquecimento").reduce((max, s) => Math.max(max, s.carga ?? 0), 0);
    Object.assign(sugestao, {
      acao: "manter",
      carga: sessoesNormais.length > 0 ? ultimaCarga : sugestao.carga,
      repsAlvo: cfg.repsMax,
      motivo: "Explosivo: toda repetição no máximo de velocidade. Não é pra ficar pesado — pare a série se a velocidade (ou a altura do salto) cair.",
    });
  }

  // Sem histórico pra calcular: usa a carga sugerida do exercício, se houver.
  if (sessoesNormais.length === 0 && exercicio.cargaSugerida) {
    const referenciaId = exercicio.cargaSugerida.percentualDe?.exercicioId;
    const inicial = cargaInicialSugerida({
      cargaSugerida: exercicio.cargaSugerida,
      sessoesReferencia: referenciaId ? agruparSessoesAnteriores(await getHistoricoCompletoDoExercicio(db, referenciaId), hoje) : [],
      incremento: incrementoCarga,
    });
    Object.assign(sugestao, { acao: "primeira_vez", ...inicial, inicial: true });
  }

  // Plano novo: a 1ª vez de cada exercício começa na carga de partida da ficha
  // (não vale pra um exercício trocado na hora, que é outro movimento).
  const partida = exercicio.prescricao?.exercicioId === exercicio.id
    ? cargaDePartidaDoPlano({ prescricao: exercicio.prescricao, inicioPlano: ficha?.inicioPlano, sessoes: sessoesNormais })
    : null;
  if (partida) Object.assign(sugestao, { acao: "manter", repsAlvo: cfg.repsMin, ...partida });

  // Dia adaptado pelo Noah: quem manda é a carga dele. Exercício trocado na
  // hora herda a prescrição, mas não a carga (é de outro movimento).
  const doNoah = exercicio.prescricao?.adaptadoNoah && exercicio.prescricao.exercicioId === exercicio.id
    ? exercicio.prescricao : null;
  if (doNoah) {
    Object.assign(sugestao, {
      acao: "manter",
      carga: doNoah.cargaAdaptada ?? sugestao.carga,
      repsAlvo: cfg.repsMin,
      motivo: `Noah: ${doNoah.notaNoah}`,
    });
  }

  // Primeira vez sem barra: começa em 0 e a nota pede pra ajustar — antes
  // entrava 5 kg sem perguntar (até na prancha).
  const cargaPadrao = sugestao.carga
    ?? (exercicio.equipamento === "barra" ? equipamento.pesoBarra : 0);
  // A carga do Noah entra exata, sem arredondar pro incremento.
  let cargaSelecionada = doNoah?.cargaAdaptada ?? Math.max(0, arredondarIncremento(cargaPadrao, incrementoCarga));

  // Reps começam na meta da série (vinda da progressão) e o RIR começa
  // vazio: é respondido na folha "Como foi a série?" ao terminar. Antes os
  // dois vinham pré-preenchidos e eram gravados sem ninguém editar.
  function valoresIniciaisParaSerie() {
    return { reps: sugestao.repsAlvo ?? cfg.repsMin, rir: null };
  }

  let repsAtual = sugestao.repsAlvo ?? cfg.repsMin;
  let rirAtual = null;
  let campoAtivo = "carga";

  const root = document.createElement("div");
  root.className = "tela-execucao";

  // Relógio da sessão: um no topo da tela, um (compacto) que vai pro telão
  // cada vez que ele abre — é onde a pessoa fica durante a série e o
  // descanso — e um na barra compacta. Todos param junto com a tela (pararTudo).
  const relogiosSessao = inicioSessaoTs != null
    ? [montarRelogioSessao(inicioSessaoTs), montarRelogioSessao(inicioSessaoTs, { compacto: true }), montarRelogioSessao(inicioSessaoTs, { compacto: true })]
    : [];

  function voltar() {
    // Com o telão aberto e um cronômetro rodando (descanso ou trabalho),
    // sair por aqui minimiza em vez de matar o cronômetro sem deixar a
    // bolha flutuante pra voltar depois — mesmo caminho do botão "⌄" do
    // telão. Sem cronômetro ativo (ainda na contagem, ou nenhuma série
    // começada), continua fechando normalmente.
    if (telaCheiaAtual && (cronometroAtivo || inicioTrabalhoTs != null)) {
      telaCheiaAtual.minimizar();
      return;
    }
    if (onFechar) onFechar();
  }

  // Ações do exercício: os botões continuam sendo os mesmos (com toda a
  // lógica que já tinham, ligada mais abaixo), só não ficam mais soltos no
  // cabeçalho — o menu "⋯" chama cada um. Eram quatro pílulas empilhadas
  // ao lado do nome, espremendo o título.
  const trocarBtn = document.createElement("button");
  trocarBtn.type = "button";
  const acoesMenu = [{ rotulo: "Trocar exercício", detalhe: "Só hoje. A ficha não muda.", botao: trocarBtn }];
  if (onExercicioAdiado && total > 1) {
    const adiarBtn = document.createElement("button");
    adiarBtn.type = "button";
    // Mesma trava do botão primário: dois toques rápidos aqui disparavam
    // onExercicioAdiado duas vezes antes da tela seguinte terminar de
    // montar, arriscando o mesmo tipo de índice corrompido.
    let adiandoEmAndamento = false;
    adiarBtn.addEventListener("click", async () => {
      if (adiandoEmAndamento) return;
      adiandoEmAndamento = true;
      try {
        await onExercicioAdiado(exercicio.id);
      } finally {
        adiandoEmAndamento = false;
      }
    });
    acoesMenu.push({ rotulo: "Deixar pra depois", detalhe: "Vai pro fim da fila de hoje.", botao: adiarBtn });
  }
  // "Já fiz / pular / superset": exercício feito sem o app acompanhar, que
  // não vai ser feito hoje, ou emendado com outro.
  const jaFizBtn = document.createElement("button");
  jaFizBtn.type = "button";
  acoesMenu.push({ rotulo: "Opções do exercício", detalhe: "Já fiz tudo, não vou fazer hoje, superset.", botao: jaFizBtn });
  const diaCicloBtn = document.createElement("button");
  diaCicloBtn.type = "button";
  acoesMenu.push({ rotulo: "Dia do ciclo", detalhe: "Trocar qual dia da ficha é hoje.", botao: diaCicloBtn, rolarAte: () => painelDiaCiclo });
  // Personal: a orientação é montada na hora (a carga sugerida já está
  // calculada acima); o recado só entra se ainda for pra esta vez.
  function abrirPersonal() {
    const potencia = Boolean(exercicio.prescricao?.potencia);
    let aquecimento = [];
    if (!potencia && cargaSelecionada > 0) {
      if (exercicio.equipamento === "barra") aquecimento = gerarEscadaAquecimento(cargaSelecionada, equipamento.pesoBarra);
      else if (precisaDeAquecimento(exercicio)) aquecimento = gerarAquecimentoComposto(cargaSelecionada, incrementoCarga);
    }
    abrirPersonalExercicio({
      nome: exercicio.nome,
      orientacao: montarOrientacaoPersonal({
        sugestao: { ...sugestao, carga: sugestao.carga ?? (cargaSelecionada > 0 ? cargaSelecionada : null) },
        cfg,
        totalSeries: totalSeriesAlvo,
        prescricao: exercicio.prescricao ?? {},
        aquecimento,
        // Recado escrito antes da ficha atual falava de outro treino.
        recado: !diaAdaptado && recadoValido(recadoPersonal, sessoesNormais[0] ?? null)
          && String(recadoPersonal.escritoEm).slice(0, 10) >= (ficha?.inicioPlano ? ficha.dataAtualizacao : "") ? recadoPersonal : null,
      }),
    });
  }
  acoesMenu.unshift({ rotulo: "Dicas do personal", detalhe: "Carga de hoje, séries, aquecimento e recado.", botao: { click: abrirPersonal } });

  const abrirMenu = () => abrirMenuExercicio(acoesMenu.map((acao) => ({
    rotulo: acao.rotulo,
    detalhe: acao.detalhe,
    acao: () => {
      acao.botao.click();
      if (acao.rolarAte) acao.rolarAte().scrollIntoView({ behavior: "smooth", block: "center" });
    },
  })));

  const ICONE_VOLTAR = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`;
  const ICONE_MAIS = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>`;
  function criarBotaoPersonal() {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "exec-personal-chip";
    botao.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.7 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M9 11h6M9 14.5h3.5"/></svg><span>Dicas do personal</span>`;
    botao.addEventListener("click", () => abrirPersonal());
    return botao;
  }

  const temImagem = Boolean(exercicio.imagemUrl);
  let heroiEl = null;
  let barraEl = null;

  if (temImagem) {
    // Com imagem: ela abre a tela grande, de borda a borda — é quando a
    // pessoa chega no exercício que precisa achar a máquina. Depois da 1ª
    // série ela encolhe numa barra com miniatura (atualizarCompacto), e a
    // barra também aparece sozinha ao rolar pra baixo. Tocar na imagem abre
    // o visor com o "como executar".
    heroiEl = document.createElement("section");
    heroiEl.className = "exec-heroi";
    heroiEl.innerHTML = `
      <div class="exec-heroi-corpo">
        <button type="button" class="exec-heroi-foto" aria-label="Ver a imagem do exercício"><img alt=""></button>
        <div class="exec-heroi-topo">
          <button type="button" class="icon-btn voltar-btn" aria-label="Voltar">${ICONE_VOLTAR}</button>
          <button type="button" class="icon-btn exec-mais-btn" aria-label="Mais opções do exercício">${ICONE_MAIS}</button>
        </div>
        <div class="exec-heroi-texto">
          <div class="date-label">Exercício ${indice} de ${total}</div>
          <h1 class="exec-heroi-nome"></h1>
        </div>
      </div>
    `;
    heroiEl.querySelector("img").src = exercicio.imagemUrl;
    heroiEl.querySelector(".exec-heroi-nome").textContent = exercicio.nome;
    root.appendChild(heroiEl);
    const info = document.createElement("div");
    info.className = "exec-heroi-info";
    if (relogiosSessao.length > 0) info.appendChild(relogiosSessao[0].elemento);
    info.appendChild(criarBotaoPersonal());
    root.appendChild(info);

    barraEl = document.createElement("div");
    barraEl.className = "exec-barra";
    barraEl.innerHTML = `
      <button type="button" class="icon-btn voltar-btn" aria-label="Voltar">${ICONE_VOLTAR}</button>
      <button type="button" class="exec-barra-mini" aria-label="Ver a imagem do exercício"><img alt=""></button>
      <div class="exec-barra-txt"><strong></strong></div>
      <button type="button" class="icon-btn exec-mais-btn" aria-label="Mais opções do exercício">${ICONE_MAIS}</button>
    `;
    barraEl.querySelector("img").src = exercicio.imagemUrl;
    barraEl.querySelector("strong").textContent = exercicio.nome;
    if (relogiosSessao.length > 0) barraEl.querySelector(".exec-barra-txt").appendChild(relogiosSessao[2].elemento);
    root.appendChild(barraEl);

    for (const foto of [heroiEl.querySelector(".exec-heroi-foto"), barraEl.querySelector(".exec-barra-mini")]) {
      foto.addEventListener("click", () => abrirVisorExercicio(exercicio));
    }
  } else {
    // Sem imagem (ainda não subida pra este exercício): o cabeçalho de
    // sempre, só com o menu "⋯" no lugar das quatro pílulas.
    const header = document.createElement("header");
    header.className = "top exec-header";
    header.innerHTML = `
      <div style="display:flex; align-items:center; gap:12px; min-width:0;">
        <button type="button" class="icon-btn voltar-btn" aria-label="Voltar">${ICONE_VOLTAR}</button>
        <div style="min-width:0;">
          <div class="date-label">Exercício ${indice} de ${total}</div>
          <div class="day-title exec-titulo"></div>
        </div>
      </div>
      <button type="button" class="icon-btn exec-mais-btn" aria-label="Mais opções do exercício">${ICONE_MAIS}</button>
    `;
    header.querySelector(".exec-titulo").textContent = exercicio.nome;
    if (relogiosSessao.length > 0) header.querySelector(".exec-titulo").after(relogiosSessao[0].elemento);
    root.appendChild(header);
    const info = document.createElement("div");
    info.className = "exec-heroi-info";
    info.appendChild(criarBotaoPersonal());
    root.appendChild(info);
  }
  root.querySelectorAll(".voltar-btn").forEach((botao) => botao.addEventListener("click", voltar));
  root.querySelectorAll(".exec-mais-btn").forEach((botao) => botao.addEventListener("click", abrirMenu));

  // Barra compacta: visível depois da 1ª série registrada (já está na
  // máquina, a imagem grande só ocuparia espaço) ou rolando pra além da
  // imagem. Sem imagem não existe barra.
  function atualizarCompacto() {
    if (!barraEl) return;
    const compacto = seriesHoje.length > 0;
    root.classList.toggle("exec-compacto", compacto);
    // Fora da página (1ª renderização, antes de a tela entrar), a posição
    // vem zerada e pareceria que já rolou pra além da imagem.
    const passouDaImagem = heroiEl.isConnected && heroiEl.getBoundingClientRect().bottom < 72;
    barraEl.classList.toggle("visivel", compacto || passouDaImagem);
  }
  if (barraEl) window.addEventListener("scroll", atualizarCompacto, { passive: true });

  const main = document.createElement("main");
  root.appendChild(main);

  // Trocar o dia do ciclo sem sair da execução — é o momento mais prático
  // pra testar como fica outro dia, sem precisar voltar pra Config, mudar
  // lá e reabrir a fila. Mesma escrita que a seção "Dia do ciclo" de
  // Config (js/screens/config.js): grava em config/sequenciaSemanal.
  const painelDiaCiclo = document.createElement("div");
  painelDiaCiclo.className = "ferramentas-painel";
  main.appendChild(painelDiaCiclo);

  diaCicloBtn.addEventListener("click", async () => {
    const abrindo = !painelDiaCiclo.classList.contains("aberto");
    if (abrindo) {
      const diaAtual = await determinarDiaDeHoje(db, hoje);
      painelDiaCiclo.innerHTML = `
        <div class="ferramentas-painel-corpo">
          <div class="set-field">
            <label>Dia do ciclo
              <select class="dia-ciclo-select">
                ${diasDaFicha(ficha).map((d) => `<option value="${d.numero}"${d.numero === diaAtual ? " selected" : ""}>${d.letra ? "" : `Dia ${d.numero} — `}${d.titulo}</option>`).join("")}
              </select>
            </label>
          </div>
          <button type="button" class="swap-pill dia-ciclo-salvar" style="width:100%;">Salvar</button>
          <div class="prev-hint dia-ciclo-status" style="padding:8px 0 0;"></div>
        </div>
      `;
      const status = painelDiaCiclo.querySelector(".dia-ciclo-status");
      painelDiaCiclo.querySelector(".dia-ciclo-salvar").addEventListener("click", async () => {
        const novoDia = Number(painelDiaCiclo.querySelector(".dia-ciclo-select").value);
        await registrarDiaDaSessao(db, novoDia, hoje, false, { manual: true });
        status.textContent = `Salvo — volte pra fila (←) pra ver o dia ${novoDia}.`;
      });
    }
    painelDiaCiclo.classList.toggle("aberto", abrindo);
  });

  if (exercicio.equipamento === "barra") {
    const ferramentasPill = document.createElement("button");
    ferramentasPill.type = "button";
    ferramentasPill.className = "swap-pill";
    ferramentasPill.textContent = "Ferramentas";
    ferramentasPill.style.margin = "0 0 16px";
    main.appendChild(ferramentasPill);

    const painelFerramentas = document.createElement("div");
    painelFerramentas.className = "ferramentas-painel";
    main.appendChild(painelFerramentas);

    ferramentasPill.addEventListener("click", () => {
      const abrindo = !painelFerramentas.classList.contains("aberto");
      if (abrindo) {
        const pesoAlvo = cargaSelecionada > 0 ? cargaSelecionada : equipamento.pesoBarra;
        const anilhas = calcularAnilhas(pesoAlvo, equipamento.pesoBarra, equipamento.anilhasDisponiveis);
        const aquecimento = gerarEscadaAquecimento(pesoAlvo, equipamento.pesoBarra);

        const textoAnilhas = anilhas.anilhasPorLado.length > 0
          ? `${anilhas.anilhasPorLado.join(" + ")} kg por lado`
          : "Sem anilhas — só a barra";
        const textoAquecimento = aquecimento
          .map((p) => `${p.peso} kg × ${p.reps}`)
          .join(" → ");

        painelFerramentas.innerHTML = `
          <div class="ferramentas-painel-corpo">
            <div class="prev-hint">
              <b>Anilhas para ${pesoAlvo} kg:</b> ${textoAnilhas}${anilhas.atingivel ? "" : ` (falta ${anilhas.restante} kg por lado)`}
            </div>
            <div class="anilhas-visual"></div>
            <div class="prev-hint">
              <b>Aquecimento:</b> ${textoAquecimento || "—"}
            </div>
          </div>
        `;
        painelFerramentas.querySelector(".anilhas-visual").appendChild(montarVisualAnilhas(anilhas.anilhasPorLado, equipamento.pesoBarra));
      }
      painelFerramentas.classList.toggle("aberto", abrindo);
    });
  }

  // Linha do tempo: uma marca por série-alvo, com o resultado embaixo assim
  // que a série é registrada — substitui a antiga lista vertical + os dois
  // tiles do topo, que repetiam o mesmo número de carga de três jeitos.
  const linhaTempoEl = document.createElement("div");
  linhaTempoEl.className = "exec-linha-tempo";
  linhaTempoEl.style.setProperty("--exec-series", totalSeriesAlvo);
  linhaTempoEl.innerHTML = `<div class="exec-lt-barra"></div><div class="exec-lt-marcas"></div>`;
  main.appendChild(linhaTempoEl);

  // O trio carga/reps/RIR: só um fica "aceso" por vez (o que a tela está
  // perguntando agora), e o controle −/+ embaixo serve o campo aceso. Tocar
  // num campo apagado (quando permitido) passa o controle pra ele.
  const trioEl = document.createElement("div");
  trioEl.className = "exec-trio";
  trioEl.innerHTML = `
    <button type="button" class="exec-campo" data-campo="carga"><div class="rot">Carga</div><span class="val"></span></button>
    <button type="button" class="exec-campo" data-campo="reps"><div class="rot">Reps</div><span class="val"></span></button>
    <button type="button" class="exec-campo" data-campo="rir"><div class="rot">RIR</div><span class="val"></span></button>
  `;
  main.appendChild(trioEl);

  const controleEl = document.createElement("div");
  controleEl.className = "exec-controle";
  controleEl.innerHTML = `
    <button type="button" class="menos" aria-label="Diminuir">−</button>
    <span class="qual">Ajustando<b></b></span>
    <button type="button" class="mais" aria-label="Aumentar">+</button>
  `;
  main.appendChild(controleEl);

  const notaEl = document.createElement("p");
  notaEl.className = "exec-nota";
  main.appendChild(notaEl);

  // Anotação por exercício (salva ao sair do campo). A de dias anteriores
  // aparece em cima, pra lembrar de ajuste de máquina, incômodo etc.
  const anotacaoEl = document.createElement("div");
  anotacaoEl.className = "exec-anotacao";
  anotacaoEl.innerHTML = `
    <p class="exec-anotacao-anterior" hidden></p>
    <label class="exec-anotacao-rot">Anotação de hoje
      <textarea rows="1" maxlength="280" placeholder="ex.: banco no furo 3, ombro incomodou na 3ª"></textarea>
    </label>
  `;
  if (ultimaNota) {
    const anterior = anotacaoEl.querySelector(".exec-anotacao-anterior");
    anterior.hidden = false;
    anterior.textContent = `Da última vez (${formatarDataCurta(ultimaNota.data)}): ${ultimaNota.texto}`;
  }
  const campoAnotacao = anotacaoEl.querySelector("textarea");
  campoAnotacao.value = notaDeHoje;
  ativarAutoResize(campoAnotacao);
  let anotacaoSalva = notaDeHoje;
  const salvarAnotacao = async () => {
    if (campoAnotacao.value.trim() === anotacaoSalva.trim()) return;
    anotacaoSalva = campoAnotacao.value;
    await salvarNotaExercicio(db, exercicio.id, hoje, campoAnotacao.value);
  };
  campoAnotacao.addEventListener("change", salvarAnotacao);
  campoAnotacao.addEventListener("blur", salvarAnotacao);
  main.appendChild(anotacaoEl);

  // Guia de cadência: mora no telão de tela cheia, que só existe enquanto a
  // série está em andamento — construído sob demanda em iniciarTrabalho().
  const ajusteSalvo = await getAjusteCadencia(db, exercicio.id);
  const cadenciaDaFicha = cadenciaDoExercicio(exercicio);
  let cadenciaAtual = cadenciaDoExercicio(exercicio, ajusteSalvo);
  let temAjuste = Boolean(ajusteSalvo);
  let telaCheiaAtual = null;

  const ritmoEl = document.createElement("button");
  ritmoEl.type = "button";
  ritmoEl.className = "exec-ritmo";
  main.appendChild(ritmoEl);

  function renderizarRitmo() {
    ritmoEl.innerHTML = `<span class="rot">Ritmo</span><span class="txt"></span><span class="editar">Ajustar</span>`;
    const emPalavras = temAjuste ? null : ritmoEmPalavras(exercicio);
    ritmoEl.querySelector(".txt").textContent = emPalavras ?? textoDaCadencia(cadenciaAtual);
    ritmoEl.querySelector(".editar").hidden = Boolean(emPalavras);
    ritmoEl.disabled = Boolean(emPalavras);
    ritmoEl.classList.toggle("ajustado", temAjuste);
  }
  renderizarRitmo();

  // Reaproveitado pelo botão "Ritmo" da tela compacta E pela tile "ciclo" do
  // telão de tela cheia — editar o ritmo é o mesmo fluxo nos dois lugares,
  // só muda de onde foi disparado. Feito assim porque testar um ajuste de
  // ritmo é mais útil justamente com a série em andamento (o telão aberto),
  // sem precisar fechar e reabrir a tela cheia pra sentir a mudança.
  async function abrirEditorDeRitmo() {
    const resultado = await abrirEditorCadencia({
      nomeExercicio: exercicio.nome,
      cadenciaAtual,
      cadenciaDaFicha,
      temAjuste,
    });
    if (!resultado) return;

    if (resultado.restaurar) {
      await limparAjusteCadencia(db, exercicio.id);
      cadenciaAtual = cadenciaDaFicha;
      temAjuste = false;
    } else {
      await salvarAjusteCadencia(db, exercicio.id, resultado.cadencia);
      cadenciaAtual = cadenciaDoExercicio(exercicio, resultado.cadencia);
      temAjuste = true;
    }
    renderizarRitmo();
    if (telaCheiaAtual) telaCheiaAtual.atualizarCadencia(cadenciaAtual);
  }

  ritmoEl.addEventListener("click", abrirEditorDeRitmo);

  // Uma única caixa flutuante pro cronômetro, compartilhada entre trabalho
  // (contando pra cima, preta) e descanso (contando pra baixo, lima). Trocar
  // de estado recolore a MESMA caixa e faz a leitura de dentro girar como um
  // carrossel vertical — a de agora sobe e sai por cima, a nova entra
  // subindo de baixo —, sempre dentro do mesmo tamanho de caixa.
  const cronometroPillEl = document.createElement("div");
  cronometroPillEl.className = "exec-cronometro exec-cronometro-oculto";
  cronometroPillEl.innerHTML = `
    <div class="carrossel">
      <div class="leitura">
        <div class="txt"></div>
        <div class="t">00:00</div>
      </div>
    </div>
    <div class="ctl" hidden>
      <button type="button" data-action="menos" aria-label="Menos 30 segundos">−30</button>
      <button type="button" data-action="mais" aria-label="Mais 30 segundos">+30</button>
    </div>
  `;
  root.appendChild(cronometroPillEl);
  const carrosselEl = cronometroPillEl.querySelector(".carrossel");
  const cronoCtlEl = cronometroPillEl.querySelector(".ctl");
  let leituraAtualEl = carrosselEl.querySelector(".leitura");
  let cronoTxtEl = leituraAtualEl.querySelector(".txt");
  let cronoTEl = leituraAtualEl.querySelector(".t");
  let transicaoTimeoutId = null;

  function concluirTransicaoCarrossel(leituraFinal) {
    if (transicaoTimeoutId) { clearTimeout(transicaoTimeoutId); transicaoTimeoutId = null; }
    carrosselEl.querySelectorAll(".leitura").forEach((el) => { if (el !== leituraFinal) el.remove(); });
    leituraFinal.classList.remove("carrossel-entrando", "carrossel-saindo");
    carrosselEl.style.height = "";
    leituraAtualEl = leituraFinal;
    cronoTxtEl = leituraFinal.querySelector(".txt");
    cronoTEl = leituraFinal.querySelector(".t");
  }

  function mostrarCronometro(estado, rotulo, valorTexto, { comTransicao = false } = {}) {
    const jaVisivel = !cronometroPillEl.classList.contains("exec-cronometro-oculto");
    cronometroPillEl.dataset.estado = estado;
    cronometroPillEl.classList.remove("exec-cronometro-oculto");

    if (!comTransicao || !jaVisivel) {
      concluirTransicaoCarrossel(leituraAtualEl);
      cronoTxtEl.textContent = rotulo;
      cronoTEl.textContent = valorTexto;
      cronoCtlEl.hidden = estado !== "descanso";
      return;
    }

    // Descanso some na hora (não faz sentido os botões ±30 ficarem visíveis
    // enquanto o carrossel ainda mostra o cronômetro de trabalho saindo).
    if (estado !== "descanso") cronoCtlEl.hidden = true;

    const alturaAtual = leituraAtualEl.getBoundingClientRect().height;
    carrosselEl.style.height = `${alturaAtual}px`;

    const saindo = leituraAtualEl;
    const entrando = saindo.cloneNode(true);
    entrando.querySelector(".txt").textContent = rotulo;
    entrando.querySelector(".t").textContent = valorTexto;
    entrando.classList.add("carrossel-entrando");
    carrosselEl.appendChild(entrando);

    // Força o navegador a pintar o estado inicial (embaixo, fora de vista)
    // antes de disparar a transição — sem isso o browser costuma juntar as
    // duas mudanças de estilo num único frame e a animação não roda.
    entrando.getBoundingClientRect();
    requestAnimationFrame(() => {
      saindo.classList.add("carrossel-saindo");
      entrando.classList.remove("carrossel-entrando");
    });

    transicaoTimeoutId = setTimeout(() => {
      concluirTransicaoCarrossel(entrando);
      cronoCtlEl.hidden = estado !== "descanso";
    }, 300);
  }

  const prescricao = exercicio.prescricao;

  const blocos = [];
  if (prescricao?.comoExecutar) blocos.push(["Como executar", prescricao.comoExecutar]);
  if (prescricao?.quandoSubirCarga) blocos.push(["Quando subir a carga", prescricao.quandoSubirCarga]);
  if (prescricao?.atencao) blocos.push(["Atenção", prescricao.atencao]);
  if (prescricao?.porqueEstaAqui) blocos.push(["Por que este exercício está aqui", prescricao.porqueEstaAqui]);
  if (blocos.length === 0 && exercicio.observacoesExecucao) {
    blocos.push(["Como executar", exercicio.observacoesExecucao]);
  }

  if (blocos.length > 0) {
    const explicacao = document.createElement("details");
    explicacao.className = "explicacao-execucao";
    explicacao.open = Boolean(mostrarExplicacaoAberta);
    const summary = document.createElement("summary");
    summary.textContent = prescricao ? "Guia do exercício" : "Como executar";
    explicacao.appendChild(summary);
    const corpoExplicacao = document.createElement("div");
    corpoExplicacao.className = "explicacao-execucao-corpo";
    for (const [titulo, texto] of blocos) {
      const h = document.createElement("h5");
      h.textContent = titulo;
      const p = document.createElement("p");
      p.textContent = texto;
      corpoExplicacao.append(h, p);
    }
    // "Ver vídeo": abre a busca do exercício no YouTube (sem chave de API
    // nem vídeo embutido — o app continua funcionando offline).
    const video = document.createElement("a");
    video.className = "swap-pill exec-ver-video";
    video.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${exercicio.nome} execução correta`)}`;
    video.target = "_blank";
    video.rel = "noopener";
    video.textContent = "Ver vídeo da execução ↗";
    corpoExplicacao.appendChild(video);
    explicacao.appendChild(corpoExplicacao);
    animarDetails(explicacao, corpoExplicacao);
    main.appendChild(explicacao);
  }

  // Dúvida livre sobre este exercício específico — a IA já sabe qual é, o
  // usuário só pergunta ("sinto isso na lombar, é normal?").
  main.appendChild(montarCaixaPerguntaIA({
    titulo: "Dúvidas sobre este exercício?",
    placeholder: "ex: sinto isso mais no ombro que no peito, é normal?",
    perguntar: (pergunta) => responderPerguntaExercicio(exercicio, pergunta),
    carregar: () => getPerguntaIAExercicio(db, hoje, exercicio.id),
    salvar: (pergunta, resposta) => salvarPerguntaIAExercicio(db, hoje, exercicio.id, { pergunta, resposta }),
  }));

  function numeroPendenteAtual() {
    for (let numero = 1; numero <= totalSeriesAlvo; numero++) {
      if (!seriesHoje.find((s) => s.serieNumero === numero)) return numero;
    }
    return null;
  }

  // Mesma barra segmentada da fila do dia, aqui com um traço por série em vez
  // de por exercício: a posição na série é lida pelo traço aceso, então a
  // marca de baixo não precisa mais repetir "série N" em texto.
  function renderizarLinhaTempo() {
    const pendente = numeroPendenteAtual();

    const barraEl = linhaTempoEl.querySelector(".exec-lt-barra");
    barraEl.innerHTML = "";
    for (let numero = 1; numero <= totalSeriesAlvo; numero++) {
      const traco = document.createElement("i");
      if (seriesHoje.some((s) => s.serieNumero === numero)) traco.className = "on";
      else if (numero === pendente) traco.className = "agora";
      barraEl.appendChild(traco);
    }

    const marcasEl = linhaTempoEl.querySelector(".exec-lt-marcas");
    marcasEl.innerHTML = "";
    for (let numero = 1; numero <= totalSeriesAlvo; numero++) {
      const feita = seriesHoje.find((s) => s.serieNumero === numero);
      const marca = document.createElement("div");
      marca.className = "exec-lt-marca";
      const anterior = ultimaPorNumero.get(numero);
      const textoAnterior = anterior ? `últ ${formatarNumero(anterior.carga)}×${anterior.reps}` : "\u00a0";
      if (feita) {
        const extras = extrasHoje.filter((x) => x.serieNumero === numero).map((x) => (x.tipoSerie === "drop" ? "+drop" : "+rp"));
        marca.innerHTML = `<div class="kg">${formatarNumero(feita.carga)}×${feita.reps}</div><div class="rir">RIR ${feita.rir ?? "—"}${extras.length ? " " + extras.join(" ") : ""}</div>`;
        // Tocar numa série feita corrige ou apaga (desfazer).
        marca.classList.add("editavel");
        marca.setAttribute("role", "button");
        marca.setAttribute("tabindex", "0");
        marca.setAttribute("aria-label", `Corrigir série ${numero}`);
        marca.addEventListener("click", () => editarSerie(feita));
      } else if (numero === pendente) {
        marca.classList.add("agora");
        marca.innerHTML = `<div class="kg">agora</div><div class="rir"></div>`;
        marca.querySelector(".rir").textContent = textoAnterior;
      } else {
        marca.classList.add("vazia");
        marca.innerHTML = `<div class="kg">—</div><div class="rir"></div>`;
        marca.querySelector(".rir").textContent = textoAnterior;
      }
      marcasEl.appendChild(marca);
    }
  }

  function renderizarTrioEControle() {
    const pendente = numeroPendenteAtual();
    const emSerie = numeroEmAndamento != null;

    const btnCarga = trioEl.querySelector('[data-campo="carga"]');
    const btnReps = trioEl.querySelector('[data-campo="reps"]');
    const btnRir = trioEl.querySelector('[data-campo="rir"]');

    btnCarga.querySelector(".val").textContent = `${formatarNumero(cargaSelecionada)} kg`;
    btnReps.querySelector(".val").textContent = formatarNumero(repsAtual);
    btnRir.querySelector(".val").textContent = formatarNumero(rirAtual);

    // Carga trava assim que a série começa — é o único momento em que
    // "trava" faz sentido, porque reps e RIR só existem depois de terminar.
    btnCarga.disabled = emSerie;
    [btnCarga, btnReps, btnRir].forEach((btn) => {
      btn.classList.toggle("ativo", btn.dataset.campo === campoAtivo);
    });

    const rotulos = { carga: "carga · kg", reps: "repetições", rir: "RIR" };
    controleEl.querySelector(".qual b").textContent = rotulos[campoAtivo];

    if (pendente == null) {
      trioEl.style.display = "none";
      controleEl.style.display = "none";
      notaEl.style.display = "none";
      return;
    }
    trioEl.style.display = "";
    controleEl.style.display = "flex";

    if (!emSerie) {
      notaEl.style.display = "";
      notaEl.innerHTML = "";
      if (seriesHoje.length === 0) {
        const sug = document.createElement("span");
        sug.className = "exec-sugestao";
        sug.textContent = sugestao.motivo;
        notaEl.append(sug, document.createElement("br"));
      }
      if (exercicio.supersetCom) {
        const sup = document.createElement("span");
        sup.className = "exec-superset-aviso";
        sup.textContent = exercicio.supersetPosicao === "A"
          ? `Superset com ${exercicio.supersetCom.nome}: depois desta série, vá direto pra ele (sem descanso).`
          : `Superset com ${exercicio.supersetCom.nome}: depois desta série vem o descanso, e aí volta pra ele.`;
        notaEl.append(sup, document.createElement("br"));
      }
      if (ultimaSessao) {
        const ultima = document.createElement("span");
        ultima.className = "exec-ultima-vez";
        ultima.textContent = `Última vez (${formatarDataCurta(ultimaSessao.data)}): ${ultimaSessao.series.map((x) => `${formatarNumero(x.carga)}×${x.reps}`).join(" · ")}`;
        notaEl.append(ultima, document.createElement("br"));
      }
      const alvo = document.createElement("span");
      alvo.innerHTML = exercicio.prescricao?.potencia
        ? `Alvo <b>${cfg.repsMax}</b> repetições por série, todas no máximo, com <b>${cfg.descansoSegundos} s</b> de pausa.`
        : `Alvo <b>${cfg.repsMin === cfg.repsMax ? cfg.repsMax : `${cfg.repsMin}–${cfg.repsMax}`}</b> reps, parando com <b>${formatarNumero(cfg.rirAlvo)}</b> sobrando.`;
      notaEl.appendChild(alvo);
      // Rampa de aquecimento pra todo composto que não usa barra (barra já
      // tem a escada completa no painel "Ferramentas").
      if (seriesHoje.length === 0 && exercicio.equipamento !== "barra" && precisaDeAquecimento(exercicio)) {
        const passos = gerarAquecimentoComposto(cargaSelecionada, incrementoCarga);
        if (passos.length > 0) {
          const aq = document.createElement("span");
          aq.textContent = ` Aquecimento antes: ${passos.map((p) => `${formatarNumero(p.peso)} kg × ${p.reps}`).join(" → ")} — ao registrar, marque "Foi aquecimento".`;
          notaEl.appendChild(aq);
        }
      }
    } else {
      notaEl.style.display = "none";
    }
  }

  function renderizarFooter() {
    const pendente = numeroPendenteAtual();
    jaFizSerieBtn.hidden = numeroEmAndamento != null || pendente == null;
    if (numeroEmAndamento != null) {
      primarioBtn.textContent = "Terminei — registrar";
    } else if (pendente == null) {
      primarioBtn.textContent = "Concluir exercício";
    } else {
      primarioBtn.textContent = `Comecei a série ${pendente}`;
    }
  }

  function renderizarTudo() {
    atualizarCompacto();
    renderizarLinhaTempo();
    renderizarTrioEControle();
    renderizarFooter();
  }

  const AJUSTES = {
    carga: (delta) => { cargaSelecionada = Math.max(0, cargaSelecionada + delta * incrementoCarga); },
    reps: (delta) => { repsAtual = Math.max(0, repsAtual + delta); },
    rir: (delta) => { rirAtual = Math.max(0, (rirAtual ?? cfg.rirAlvo) + delta); },
  };

  // O telão (se estiver aberto) espelha qualquer ajuste feito por aqui —
  // os dois controles editam as mesmas variáveis, só a exibição é dupla.
  function sincronizarTelaCheia() {
    if (telaCheiaAtual) telaCheiaAtual.atualizarValores({ carga: cargaSelecionada, reps: repsAtual, rir: rirAtual });
  }

  controleEl.querySelector(".menos").addEventListener("click", () => { AJUSTES[campoAtivo](-1); renderizarTrioEControle(); sincronizarTelaCheia(); });
  controleEl.querySelector(".mais").addEventListener("click", () => { AJUSTES[campoAtivo](1); renderizarTrioEControle(); sincronizarTelaCheia(); });

  trioEl.querySelectorAll(".exec-campo").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      campoAtivo = btn.dataset.campo;
      renderizarTrioEControle();
    });
  });

  // Só para a animação de trabalho (onda + cronômetro subindo) — usada na
  // transição pro descanso, que continua no MESMO telão em vez de fechar e
  // reabrir. Quem precisa fechar o telão de vez chama fecharTelaCheia().
  function pararAnimacaoTrabalho() {
    if (intervalTrabalho) {
      clearInterval(intervalTrabalho);
      intervalTrabalho = null;
    }
    inicioTrabalhoTs = null;
    if (telaCheiaAtual) telaCheiaAtual.pararTrabalho();
  }

  function fecharTelaCheia() {
    pararAnimacaoTrabalho();
    if (telaCheiaAtual) {
      telaCheiaAtual.elemento.remove();
      telaCheiaAtual = null;
    }
  }

  function pararDescanso({ ocultar = true } = {}) {
    if (cronometroAtivo) {
      cronometroAtivo.parar();
      cronometroAtivo = null;
    }
    if (ocultar) cronometroPillEl.classList.add("exec-cronometro-oculto");
  }

  // O navegador solta o Wake Lock sozinho assim que a aba sai de foco e não
  // devolve na volta — por isso isto é chamado tanto ao iniciar série/descanso
  // quanto ao reabrir o app, senão a tela só ficava acesa até o primeiro
  // minimizar.
  function pedirWakeLock() {
    if (!("wakeLock" in navigator)) return;
    if (wakeLockAtivo && !wakeLockAtivo.released) return;
    navigator.wakeLock.request("screen").then((lock) => { wakeLockAtivo = lock; }).catch(() => {});
  }

  function pararTudo() {
    pararDescanso();
    fecharTelaCheia();
    relogiosSessao.forEach((relogio) => relogio.parar());
    window.removeEventListener("scroll", atualizarCompacto);
    if (wakeLockAtivo) {
      wakeLockAtivo.release().catch(() => {});
      wakeLockAtivo = null;
    }
    document.removeEventListener("visibilitychange", aoVoltarAoPrimeiroPlano);
    window.removeEventListener("focus", aoVoltarAoPrimeiroPlano);
    window.removeEventListener("online", aoVoltarAoPrimeiroPlano);
  }

  function atualizarCronoTrabalho() {
    if (inicioTrabalhoTs == null) return;
    const segundos = Math.max(0, Math.floor((Date.now() - inicioTrabalhoTs) / 1000));
    const min = String(Math.floor(segundos / 60)).padStart(2, "0");
    const seg = String(segundos % 60).padStart(2, "0");
    cronoTEl.textContent = `${min}:${seg}`;
  }

  // A onda só começa a rodar de verdade depois da contagem regressiva do
  // telão — dá tempo de largar o celular na posição antes do cronômetro
  // subir.
  function comecarTrabalhoAgora(comTransicaoNoCronometro) {
    inicioTrabalhoTs = Date.now();
    mostrarCronometro("trabalho", "Em andamento", "00:00", { comTransicao: Boolean(comTransicaoNoCronometro) });
    intervalTrabalho = setInterval(atualizarCronoTrabalho, 1000);
    telaCheiaAtual.iniciarTrabalho();
  }

  // A primeira série do exercício ganha 5s ("posicione o celular" — é a
  // primeira vez chegando nesse aparelho); a partir da segunda, o celular
  // já está no lugar e bastam 3s de aviso antes de retomar.
  function duracaoContagem(numero) {
    return numero === 1
      ? { segundos: 5, rotulo: "Posicione o celular" }
      : { segundos: 3, rotulo: "Prepare-se" };
  }

  function iniciarTrabalho(numero) {
    // Começar uma nova série tem que encerrar o descanso de verdade — antes
    // disso o relógio de descanso continuava contando por baixo mesmo depois
    // de "Comecei a série" ser tocado, porque só o timer de trabalho era
    // iniciado e o de descanso nunca era parado. Se o descanso ainda estava
    // na tela, o carrossel gira pra trabalho em vez de sumir e reaparecer —
    // o ciclo trabalho→descanso→trabalho fica sempre na mesma caixa.
    const descansoVisivel = !cronometroPillEl.classList.contains("exec-cronometro-oculto");
    pararDescanso({ ocultar: !descansoVisivel });

    numeroEmAndamento = numero;
    const iniciais = valoresIniciaisParaSerie();
    repsAtual = iniciais.reps;
    rirAtual = iniciais.rir;
    campoAtivo = "reps";

    telaCheiaAtual = montarTelaSerieCheia({
      exercicio,
      cadencia: cadenciaAtual,
      cargaSelecionada,
      repsMax: cfg.repsMax,
      rirAlvo: cfg.rirAlvo,
      repsAtual,
      rirAtual,
      incrementoCarga,
      totalSeriesAlvo,
      numeroAtual: numero,
      relogioSessaoEl: relogiosSessao[1]?.elemento ?? null,
      aoFechar: fecharTelaCheia,
      aoTerminar: () => finalizarTrabalhoERegistrar(),
      aoAjustarDescanso: (delta) => { if (cronometroAtivo) cronometroAtivo.ajustar(delta); },
      // "Pular descanso": zera o restante na hora — mesma via do botão
      // "−30" levado até o fim, que já dispara aoFinalizar corretamente e
      // (com o telão aberto) já emenda direto na próxima série.
      aoPularDescanso: () => { if (cronometroAtivo) cronometroAtivo.ajustar(-cronometroAtivo.obterRestante()); },
      // Carga/reps/RIR continuam editáveis com o telão aberto — mesma
      // lógica de ajuste (AJUSTES) do trio da tela normal, só disparada
      // daqui. Reaproveitar a mesma função é o que garante que os dois
      // nunca desincronizam.
      aoAjustar: (campo, delta) => {
        AJUSTES[campo](delta);
        renderizarTrioEControle();
      },
      aoMinimizar: (infoTempo) => { if (onMinimizarSessao) onMinimizarSessao(infoTempo); },
      aoAbrirRitmo: abrirEditorDeRitmo,
    });
    root.appendChild(telaCheiaAtual.elemento);
    pedirWakeLock();

    const { segundos, rotulo } = duracaoContagem(numero);
    telaCheiaAtual.mostrarContagem(segundos, rotulo, () => comecarTrabalhoAgora(descansoVisivel));

    renderizarTudo();
  }

  // "Terminei — registrar" não grava mais direto: abre a folha "Como foi a
  // série?". Voltar dela mantém a série em andamento (cronômetro rodando).
  async function finalizarTrabalhoERegistrar() {
    const numero = numeroEmAndamento;
    const resultado = await perguntarResultadoSerie({
      numero,
      reps: repsAtual,
      rirSugerido: rirAtual,
      rirAlvo: cfg.rirAlvo,
      repsMin: cfg.repsMin,
      repsMax: cfg.repsMax,
      rotuloReps: incrementoCarga === 0 && !exercicio.prescricao?.potencia ? "Segundos / reps" : "Repetições",
      dica: exercicio.prescricao?.potencia
        ? "Explosivo: conte só as repetições feitas no máximo. No RIR, marque quantas ainda sairiam com a mesma velocidade."
        : null,
    });
    if (!resultado || numeroEmAndamento !== numero) return;
    pararAnimacaoTrabalho();
    numeroEmAndamento = null;
    campoAtivo = "carga";
    repsAtual = resultado.reps;
    rirAtual = resultado.rir;
    if (resultado.aquecimento) {
      await registrarAquecimento();
      return;
    }
    const cargaDaSerie = cargaSelecionada;
    const par = await parSupersetPendente();
    await registrarSerieAtual(numero, { comDescanso: !par });
    if (resultado.extra) await registrarMiniSerie(resultado.extra, numero, cargaDaSerie, resultado.reps, { comDescanso: !par });
    if (par) {
      fecharTelaCheia();
      // A → B sem descanso; B → A com o descanso do par.
      await onIrParaExercicio(par.id, { descansoSegundos: exercicio.supersetPosicao === "B" ? cfg.descansoSegundos : 0 });
    }
  }

  // O par do superset, se ainda tiver série por fazer hoje.
  async function parSupersetPendente() {
    const par = exercicio.supersetCom;
    if (!par || !onIrParaExercicio) return null;
    const feitas = (await getSeriesDoExercicioNaData(db, par.id, hoje)).filter(ehSerieDeTrabalho).length;
    return feitas < (par.seriesAlvo ?? 3) ? par : null;
  }

  async function registrarMiniSerie(tipo, numero, carga, reps, { comDescanso = true } = {}) {
    const mini = await perguntarMiniSerie({ tipo, carga, incremento: incrementoCarga, reps });
    if (!mini) return;
    const registro = {
      exercicioId: exercicio.id,
      data: hoje,
      musculo: exercicio.musculoPrimario,
      contribuicao: 0.5,
      tipoSerie: tipo,
      carga: mini.carga,
      reps: mini.reps,
      rir: 0,
      serieNumero: numero,
      registradaEm: Date.now(),
      semanaBloco: semanaDoBloco,
      ...marcaAdaptado,
    };
    registro.id = await registrarSerie(db, registro);
    extrasHoje.push(registro);
    renderizarTudo();
    // O descanso conta a partir do fim da mini-série.
    if (comDescanso) iniciarDescanso(cfg.descansoSegundos);
    if (onSerieRegistrada) await onSerieRegistrada();
  }

  async function registrarAquecimento() {
    await registrarSerie(db, {
      exercicioId: exercicio.id,
      data: hoje,
      musculo: exercicio.musculoPrimario,
      contribuicao: 0,
      tipoSerie: "aquecimento",
      carga: cargaSelecionada,
      reps: repsAtual,
      rir: null,
      serieNumero: 0,
      registradaEm: Date.now(),
      semanaBloco: semanaDoBloco,
      ...marcaAdaptado,
    });
    renderizarTudo();
    iniciarDescanso(DESCANSO_APOS_AQUECIMENTO_SEGUNDOS);
    if (onSerieRegistrada) await onSerieRegistrada();
  }

  function formatarRelogio(segundos) {
    const min = String(Math.floor(segundos / 60)).padStart(2, "0");
    const seg = String(segundos % 60).padStart(2, "0");
    return `${min}:${seg}`;
  }

  function iniciarDescanso(descansoSegundos) {
    if (cronometroAtivo) cronometroAtivo.parar();

    // A mesma caixa que mostrava o trabalho vira descanso: recolore de preto
    // pra lima e a leitura de dentro gira em carrossel — sobe e sai por
    // cima, a nova entra subindo de baixo.
    mostrarCronometro("descanso", "Descanso", formatarRelogio(descansoSegundos), { comTransicao: true });

    // O telão não fecha ao terminar a série — o corpo vira o anel
    // regressivo, no mesmo lugar da onda, sem trocar de tela.
    if (telaCheiaAtual) telaCheiaAtual.mostrarDescanso(descansoSegundos);

    const cronometro = criarCronometro({
      duracaoInicialSegundos: descansoSegundos,
      aoAtualizar: (restante) => {
        cronoTEl.textContent = formatarRelogio(restante);
        if (telaCheiaAtual) telaCheiaAtual.atualizarDescanso(restante, descansoSegundos);
      },
      aoFinalizar: () => {
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
        cronometroPillEl.classList.add("exec-cronometro-oculto");

        // Com o telão ainda aberto (não foi fechado na seta de voltar) e
        // ainda existindo série pendente, o descanso — zerou sozinho ou foi
        // pulado em "Pular descanso", os dois caem aqui — emenda direto
        // numa contagem de 3s pro próximo trabalho e já entra na onda
        // sozinho, sem voltar pra tela de início do exercício. Se o telão
        // foi fechado ou não sobrou série, cai no comportamento de sempre:
        // só fecha.
        const proximaSerie = numeroPendenteAtual();
        if (telaCheiaAtual && proximaSerie != null) {
          numeroEmAndamento = proximaSerie;
          const iniciais = valoresIniciaisParaSerie();
          repsAtual = iniciais.reps;
          rirAtual = iniciais.rir;
          campoAtivo = "reps";
          telaCheiaAtual.atualizarSerieAtual(proximaSerie);
          renderizarTudo();
          sincronizarTelaCheia();

          const { segundos, rotulo } = duracaoContagem(proximaSerie);
          telaCheiaAtual.mostrarContagem(segundos, rotulo, () => comecarTrabalhoAgora(false));
        } else {
          fecharTelaCheia();
        }
      },
    });

    cronometroAtivo = cronometro;

    pedirWakeLock();

    cronometro.iniciar();
  }

  // Volta a sincronizar os cronômetros com o relógio de verdade quando o app
  // volta a ficar em primeiro plano — cobre tanto o app sendo reaberto depois
  // de minimizado quanto a conexão voltando depois de instável, os dois
  // momentos em que o navegador atrasa ou pausa o setInterval e o relógio na
  // tela ficava parecendo travado ou "ainda contando" por conta própria.
  function aoVoltarAoPrimeiroPlano() {
    if (document.visibilityState === "hidden") return;
    if (cronometroAtivo) cronometroAtivo.resincronizar();
    if (inicioTrabalhoTs != null) atualizarCronoTrabalho();
    if (cronometroAtivo || inicioTrabalhoTs != null) pedirWakeLock();
  }
  document.addEventListener("visibilitychange", aoVoltarAoPrimeiroPlano);
  window.addEventListener("focus", aoVoltarAoPrimeiroPlano);
  window.addEventListener("online", aoVoltarAoPrimeiroPlano);

  cronoCtlEl.querySelector('[data-action="menos"]').addEventListener("click", () => cronometroAtivo && cronometroAtivo.ajustar(-30));
  cronoCtlEl.querySelector('[data-action="mais"]').addEventListener("click", () => cronometroAtivo && cronometroAtivo.ajustar(30));

  async function registrarSerieAtual(numero, { comDescanso = true } = {}) {
    const carga = cargaSelecionada;
    const reps = repsAtual;
    const rir = rirAtual;

    const seriesAnteriores = (await getHistoricoCompletoDoExercicio(db, exercicio.id)).filter((s) => s.tipoSerie !== "aquecimento");
    const prs = detectarPRs({ carga, reps }, seriesAnteriores.map((s) => ({ carga: s.carga, reps: s.reps })));
    const anteriorHoje = [...seriesHoje].sort((a, b) => (b.serieNumero ?? 0) - (a.serieNumero ?? 0))[0] ?? null;

    const registro = {
      exercicioId: exercicio.id,
      data: hoje,
      musculo: exercicio.musculoPrimario,
      contribuicao: 1.0,
      tipoSerie: "normal",
      carga,
      reps,
      rir,
      serieNumero: numero,
      registradaEm: Date.now(),
      semanaBloco: semanaDoBloco,
      ...marcaAdaptado,
    };

    registro.id = await registrarSerie(db, registro);
    seriesHoje.push(registro);

    renderizarTudo();
    if (comDescanso) iniciarDescanso(cfg.descansoSegundos);

    const prsRelevantes = prs.filter((p) => p.tipo !== "primeira_serie");
    if (prsRelevantes.length > 0) {
      mostrarToastPR(prsRelevantes);
      if (onPrsDetectados) onPrsDetectados(prsRelevantes);
    }

    const checagemRir = validarRir({ serieAnterior: anteriorHoje, serieAtual: registro });
    if (checagemRir.suspeitaSubestimado) mostrarToast("Calibrando o RIR", checagemRir.mensagem);

    if (onSerieRegistrada) await onSerieRegistrada();
  }

  trocarBtn.addEventListener("click", async () => {
    // Nunca sugere um exercício que já está na fila de hoje — senão trocar
    // pra ele criava duas caixas iguais na mesma sessão.
    const outrosDeHoje = new Set(idsExerciciosHoje.filter((id) => id !== exercicio.id));
    const sugestoes = sugerirSubstitutos(exercicio.id, todosExercicios, 8).filter((e) => !outrosDeHoje.has(e.id)).slice(0, 4);
    const escolhido = await abrirSubstituirExercicio({ nomeAtual: exercicio.nome, sugestoes });
    if (!escolhido) return;
    if (onExercicioSubstituido) await onExercicioSubstituido(exercicio.id, escolhido.id);
  });

  const rodape = document.createElement("div");
  rodape.className = "exec-footer";
  rodape.innerHTML = `
    <button type="button" class="exec-footer-sq historico-btn" aria-label="Histórico">${ICONE_RELOGIO}</button>
    <button type="button" class="exec-footer-secundario jafiz-serie-btn">Já fiz</button>
    <button type="button" class="exec-footer-primary primario-btn"></button>
  `;
  // Abre por cima, sem trocar de tela — histórico é informativo, não pode
  // derrubar a série/descanso em andamento por baixo (a execução inteira
  // era desmontada nessa troca antes, matando o cronômetro sem chance de
  // voltar pra ele depois).
  rodape.querySelector(".historico-btn").addEventListener("click", async () => {
    const overlayHistorico = document.createElement("div");
    overlayHistorico.className = "historico-overlay";
    const conteudo = await montarTelaHistorico(db, exercicio, () => overlayHistorico.remove());
    overlayHistorico.appendChild(conteudo);
    document.body.appendChild(overlayHistorico);
  });
  const primarioBtn = rodape.querySelector(".primario-btn");
  const jaFizSerieBtn = rodape.querySelector(".jafiz-serie-btn");

  // Esqueceu de dar play: a série já aconteceu, só falta registrar. Vai
  // direto pra folha "Como foi a série?" e, ao registrar, o descanso começa
  // normalmente.
  let jaFizEmAndamento = false;
  jaFizSerieBtn.addEventListener("click", async () => {
    if (jaFizEmAndamento || numeroEmAndamento != null) return;
    const pendente = numeroPendenteAtual();
    if (pendente == null) return;
    jaFizEmAndamento = true;
    try {
      numeroEmAndamento = pendente;
      const iniciais = valoresIniciaisParaSerie();
      repsAtual = iniciais.reps;
      rirAtual = iniciais.rir;
      await finalizarTrabalhoERegistrar();
      if (numeroEmAndamento === pendente) {
        // Cancelou a folha: nada foi registrado.
        numeroEmAndamento = null;
        renderizarTudo();
      }
    } finally {
      jaFizEmAndamento = false;
    }
  });

  async function registrarExercicioInteiro() {
    if (numeroEmAndamento != null) return;
    const pendentes = [];
    for (let numero = 1; numero <= totalSeriesAlvo; numero++) {
      if (!seriesHoje.some((serie) => serie.serieNumero === numero)) pendentes.push(numero);
    }
    if (pendentes.length === 0) return;
    const resultado = await perguntarExercicioInteiro({
      nome: exercicio.nome,
      carga: cargaSelecionada,
      incremento: incrementoCarga,
      series: pendentes.length,
      reps: repsAtual,
      rirAlvo: cfg.rirAlvo,
      repsMin: cfg.repsMin,
      repsMax: cfg.repsMax,
    });
    if (!resultado) return;

    // Registrou mais séries que o previsto: numera depois da última.
    const numeros = [...pendentes];
    let proximo = Math.max(totalSeriesAlvo, ...seriesHoje.map((serie) => serie.serieNumero ?? 0));
    while (numeros.length < resultado.series) numeros.push(++proximo);
    const usados = numeros.slice(0, resultado.series);
    const agora = Date.now();
    for (const [i, numero] of usados.entries()) {
      const registro = {
        exercicioId: exercicio.id,
        data: hoje,
        musculo: exercicio.musculoPrimario,
        contribuicao: 1.0,
        tipoSerie: "normal",
        carga: resultado.carga,
        reps: resultado.reps,
        rir: i === usados.length - 1 ? resultado.rir : null,
        serieNumero: numero,
        registradaEm: agora,
        semanaBloco: semanaDoBloco,
        ...marcaAdaptado,
        registradaDepois: true,
      };
      registro.id = await registrarSerie(db, registro);
      seriesHoje.push(registro);
    }
    cargaSelecionada = resultado.carga;
    renderizarTudo();
    if (onSerieRegistrada) await onSerieRegistrada();
    if (onProximoExercicio) await onProximoExercicio();
  }

  async function editarSerie(feita) {
    if (numeroEmAndamento != null || feita.id == null) return;
    const resultado = await perguntarEdicaoSerie({
      numero: feita.serieNumero, carga: feita.carga, reps: feita.reps, rir: feita.rir, incremento: incrementoCarga,
    });
    if (!resultado) return;
    if (resultado.acao === "apagar") {
      const confirmou = await confirmarAcao({
        titulo: "Apagar esta série?",
        mensagem: `Série ${feita.serieNumero}: ${formatarNumero(feita.carga)} kg × ${feita.reps}. Ela volta a ficar pendente.`,
        textoConfirmar: "Apagar",
        destrutivo: true,
      });
      if (!confirmou) return;
      await excluirSerie(db, feita.id);
      const indice = seriesHoje.indexOf(feita);
      if (indice >= 0) seriesHoje.splice(indice, 1);
      // Desfez a série que acabou de fazer: o descanso dela não vale mais.
      if (cronometroAtivo && !telaCheiaAtual) pararDescanso();
      renderizarTudo();
      return;
    }
    const patch = { carga: resultado.carga, reps: resultado.reps, rir: resultado.rir };
    await atualizarSerie(db, feita.id, patch);
    Object.assign(feita, patch);
    renderizarTudo();
  }

  async function pularExercicioHoje() {
    const confirmou = await confirmarAcao({
      titulo: "Não vai fazer hoje?",
      mensagem: "O exercício sai da lista de hoje — dá pra desfazer na fila. Nenhuma série é registrada, e a ficha não muda. Se for por dor, vale anotar nas observações do treino.",
      textoConfirmar: "Não vou fazer hoje",
    });
    if (confirmou && onExercicioPulado) await onExercicioPulado(exercicio.id);
  }

  jaFizBtn.addEventListener("click", async () => {
    if (numeroEmAndamento != null) return;
    const escolha = await escolherJaFizOuPular({
      podePular: Boolean(onExercicioPulado),
      temPendente: numeroPendenteAtual() != null,
      podeSuperset: Boolean(onCriarSuperset) && outrosExerciciosHoje.length > 0,
      emSuperset: Boolean(exercicio.supersetCom),
    });
    if (escolha === "jaFiz") await registrarExercicioInteiro();
    if (escolha === "pular") await pularExercicioHoje();
    if (escolha === "desfazerSuperset" && onDesfazerSuperset) await onDesfazerSuperset();
    if (escolha === "superset") {
      const outro = await escolherParSuperset(outrosExerciciosHoje);
      if (outro) await onCriarSuperset(outro.id);
    }
  });
  // Sem essa trava, um segundo toque rápido em "Concluir exercício" — bem
  // fácil de acontecer, é o botão mais tocado da tela — disparava
  // onProximoExercicio() de novo antes do primeiro terminar de montar a
  // tela seguinte (ele nunca era esperado/`await`ado aqui). Isso incrementa
  // o índice duas vezes, pulando o exercício seguinte de verdade — some da
  // tela até a pessoa voltar pra fila e reabrir manualmente, que é onde o
  // estado real (correto) volta a ser lido do zero.
  let acaoEmAndamento = false;
  primarioBtn.addEventListener("click", async () => {
    if (acaoEmAndamento) return;
    acaoEmAndamento = true;
    try {
      if (numeroEmAndamento != null) {
        await finalizarTrabalhoERegistrar();
        return;
      }
      const pendente = numeroPendenteAtual();
      if (pendente == null) {
        if (onProximoExercicio) await onProximoExercicio();
        return;
      }
      iniciarTrabalho(pendente);
    } finally {
      acaoEmAndamento = false;
    }
  });
  root.appendChild(rodape);

  renderizarTudo();
  if (descansoInicialSegundos > 0) iniciarDescanso(descansoInicialSegundos);

  root._dispose = pararTudo;

  // Personal abre sozinho ao chegar no exercício pela 1ª vez no dia, antes
  // da 1ª série. Não no meio de um superset (já entra com descanso rodando).
  // Lembrado por aparelho (localStorage) — é preferência de exibição.
  const chaveVisto = `personalVisto:${hoje}:${exercicio.id}`;
  let jaViu = true;
  try { jaViu = localStorage.getItem(chaveVisto) === "1"; } catch { /* sem storage: não abre sozinho */ }
  if (!jaViu && seriesHoje.length === 0 && descansoInicialSegundos <= 0) {
    setTimeout(() => {
      if (!root.isConnected) return;
      try { localStorage.setItem(chaveVisto, "1"); } catch { /* segue */ }
      abrirPersonal();
    }, 450);
  }

  return root;
}

// Folhinha com as duas opções de "Já fiz / pular". Mesmo esqueleto das
// outras folhas (js/screens/substituirExercicio.js).
function escolherParSuperset(outros) {
  return escolherJaFizOuPular({
    titulo: "Superset com qual?",
    itens: outros.map((o) => [o, o.nome, "alternar"]),
  });
}

function escolherJaFizOuPular({ podePular, temPendente, podeSuperset = false, emSuperset = false, titulo = null, itens = null }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "carga-sheet-overlay";
    overlay.innerHTML = `
      <div class="carga-sheet substituir-sheet">
        <div class="carga-sheet-handle"></div>
        <h3></h3>
        <div class="substituir-lista"></div>
        <div class="carga-sheet-acoes"><button type="button" class="carga-sheet-cancelar">Cancelar</button></div>
      </div>
    `;
    overlay.querySelector("h3").textContent = titulo ?? "Este exercício";
    const lista = overlay.querySelector(".substituir-lista");
    const opcoes = itens ?? [];
    if (!itens) {
      if (temPendente) opcoes.push(["jaFiz", "Já fiz — registrar tudo de uma vez", "fiz sem o app"]);
      if (podePular) opcoes.push(["pular", "Não vou fazer hoje", "sai da lista"]);
      if (emSuperset) opcoes.push(["desfazerSuperset", "Desfazer o superset", "volta ao normal"]);
      else if (podeSuperset) opcoes.push(["superset", "Fazer em superset com…", "alternado"]);
    }
    for (const [valor, texto, detalhe] of opcoes) {
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className = "substituir-item";
      botao.innerHTML = `<span class="nm"></span><span class="eq"></span>`;
      botao.querySelector(".nm").textContent = texto;
      botao.querySelector(".eq").textContent = detalhe;
      botao.addEventListener("click", () => fechar(valor));
      lista.appendChild(botao);
    }
    document.body.appendChild(overlay);
    const sheetEl = overlay.querySelector(".carga-sheet");
    sheetEl.style.transform = "translate3d(0, 100%, 0)";
    animarSpring(sheetEl, { y: sheetEl.getBoundingClientRect().height || 260 }, { y: 0 }, { rigidez: 340, amortecimento: 30 });
    requestAnimationFrame(() => overlay.classList.add("aberta"));
    let fechada = false;
    function fechar(resultado) {
      if (fechada) return;
      fechada = true;
      overlay.classList.remove("aberta");
      const altura = sheetEl.getBoundingClientRect().height || 260;
      animarSpring(sheetEl, { y: 0 }, { y: altura }, { rigidez: 420, amortecimento: 36 }).finalizado.then(() => overlay.remove());
      resolve(resultado);
    }
    overlay.querySelector(".carga-sheet-cancelar").addEventListener("click", () => fechar(null));
    overlay.addEventListener("click", (evento) => { if (evento.target === overlay) fechar(null); });
  });
}

function mostrarToast(rotulo, mensagem) {
  const toast = document.createElement("div");
  toast.className = "rest-bar toast-flutuante";
  toast.setAttribute("role", "status");
  toast.style.position = "fixed";
  toast.style.left = "50%";
  toast.style.bottom = `${proximoOffsetToast()}px`;
  toast.style.width = "calc(100% - 44px)";
  toast.style.maxWidth = "398px";
  toast.style.zIndex = "10";
  toast.innerHTML = `<div><div class="label"></div><div class="time" style="font-size:0.85rem;line-height:1.4;"></div></div>`;
  toast.querySelector(".label").textContent = rotulo;
  toast.querySelector(".time").textContent = mensagem;
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("mostrado"));
  setTimeout(() => {
    toast.classList.remove("mostrado");
    setTimeout(() => toast.remove(), 400);
  }, 6000);
}

function mostrarToastPR(prs) {
  const toast = document.createElement("div");
  toast.className = "rest-bar toast-flutuante";
  toast.setAttribute("role", "status");
  toast.style.position = "fixed";
  toast.style.left = "50%";
  toast.style.bottom = `${proximoOffsetToast()}px`;
  toast.style.width = "calc(100% - 44px)";
  toast.style.maxWidth = "398px";
  toast.style.zIndex = "10";
  toast.innerHTML = `<div><div class="label">🏆 Recorde pessoal</div><div class="time" style="font-size:1rem;">${prs.map((p) => p.mensagem).join(" ")}</div></div>`;
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("mostrado"));
  setTimeout(() => {
    toast.classList.remove("mostrado");
    setTimeout(() => toast.remove(), 400);
  }, 4000);
}

function proximoOffsetToast() {
  const existentes = document.querySelectorAll(".toast-flutuante").length;
  return 108 + existentes * 64;
}
