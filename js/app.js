// js/app.js
import { openDatabase, get, put } from "./data/db.js";
import { seedIfNeeded, trazerRevisoesDoRepositorio } from "./data/seed.js";
import { carregarCacheDeChaves } from "./data/chavesApi.js";
import { initAutoSync, enviarDadosPessoaisUmaVez, sincronizarTudo } from "./data/sync.js";
import { treinoDeHoje } from "./engine/sessao.js";
import { getTreinoAberto, getUltimoDiaRegistrado } from "./data/sequenciaSemanal.js";
import { getFicha } from "./data/ficha.js";
import { baixarAdaptacoes } from "./data/adaptacoes.js";
import { baixarExerciciosNoah } from "./data/exerciciosNoah.js";
import { receberImagensNoah } from "./data/imagensNoah.js";
import { montarIndicadorSync } from "./screens/indicadorSync.js";
import { isConfigured as supabaseConfigurado, veioDoLinkDeNovaSenha, erroDoLinkDeLogin } from "./data/supabaseClient.js";
import { getHabito } from "./data/habitos.js";
import { getCheckin } from "./data/checkin.js";
import { getSeriesDoDia } from "./data/historico.js";
import { montarPopupPerguntasDiarias } from "./screens/perguntasDiarias.js";
import { getMedidas } from "./data/medidas.js";
import { deveLembrarCreatina, deveLembrarFotosMedidas, devePedirReavaliacaoFase, calcularDataReavaliacaoSugerida, deveLembrarTreino } from "./engine/lembretes.js";
import { permissaoConcedida, mostrarNotificacao } from "./lib/notificacoes.js";
import { montarTelaTreino } from "./screens/treino.js";
import { montarFluxoSessao } from "./screens/sessao.js";
import { montarTelaBiblioteca } from "./screens/biblioteca.js";
import { montarTelaConfig } from "./screens/config.js";
import { montarTelaEvolucao } from "./screens/evolucao.js";
import { montarTelaHistoricoSessoes } from "./screens/historicoSessoes.js";
import { montarTelaDivisao } from "./screens/divisao.js";
import { montarTelaDieta } from "./screens/dieta.js";
import { montarTelaVolei } from "./screens/volei.js";
import { montarTelaCardio } from "./screens/cardioTimer.js";
import { trocarConteudo } from "./screens/transicaoTela.js";
import { montarWidgetFlutuante } from "./screens/widgetFlutuante.js";
import { definirCronometroFlutuante, limparCronometroFlutuante } from "./lib/timerFlutuante.js";
import { getCardioEmAndamento, limparCardioEmAndamento } from "./data/cardioEmAndamento.js";
import { religarImagensExercicios } from "./data/imagensExercicio.js";
import { baixarRecadosPersonal } from "./data/recadosPersonal.js";
import { obterTemaSalvo, aplicarTema, observarTemaDoSistema } from "./lib/tema.js";

function criarMensagem(texto) {
  const div = document.createElement("div");
  div.className = "vazio";
  div.textContent = texto;
  return div;
}

async function bootstrap() {
  // A paleta em si já foi decidida pelo script inline no <head> (evita
  // flash) — isso aqui só completa o que aquele script não faz: a cor da
  // barra de status e reagir se o SO mudar de tema com o app já aberto.
  aplicarTema(obterTemaSalvo());
  observarTemaDoSistema();

  if ("serviceWorker" in navigator) {
    registrarServiceWorker().catch((err) => {
      console.error("Falha ao registrar service worker:", err);
    });
  }

  // iOS Safari só aplica :active em elementos sem handler de toque nativo
  // (divs/sections com onclick, não <button>) se existir algum listener de
  // touchstart no documento — sem isso, o feedback de toque via CSS não
  // aparece no iPhone.
  document.addEventListener("touchstart", () => {}, { passive: true });

  const db = await openDatabase();
  await seedIfNeeded(db);
  // Antes de renderizar qualquer tela: várias leem a chave do Gemini/YouTube
  // de forma síncrona (valor padrão de parâmetro), então o cache em memória
  // (js/data/chavesApi.js) precisa estar pronto primeiro.
  await carregarCacheDeChaves(db);

  // Sem credenciais salvas isso é praticamente um no-op — o gancho fica
  // registrado, mas isConfigured() barra tudo antes de tocar rede. Nunca
  // atrasa a abertura do app: initAutoSync() não é awaited.
  if (supabaseConfigurado()) initAutoSync(db);
  // Depois da sincronização ligada: se o login trouxe do servidor uma ficha,
  // protocolo ou catálogo antigos, volta pra revisão atual e sobe ela.
  await trazerRevisoesDoRepositorio(db).catch((err) => console.error("Falha ao atualizar a ficha:", err));
  enviarDadosPessoaisUmaVez(db).catch((err) => console.error("Falha ao enviar a ficha:", err));
  // Liga as imagens do bucket aos exercícios (devolve as que se perderam e
  // traz as subidas por fora do app). Não é aguardado: a Início não mostra
  // imagem de exercício, e até abrir a fila/biblioteca já terminou.
  if (supabaseConfigurado()) religarImagensExercicios(db).catch((err) => console.error("Falha ao religar imagens:", err));
  // Recados do personal escritos pela análise do treino (direto no servidor):
  // baixa ao abrir, pra estarem no aparelho quando o exercício for aberto.
  if (supabaseConfigurado()) baixarRecadosPersonal(db).catch((err) => console.error("Falha ao baixar recados do personal:", err));

  // Voltou do link de "esqueci a senha" (ou de um link vencido): abre direto
  // a Config, onde fica o campo da senha nova.
  const abaInicial = veioDoLinkDeNovaSenha() || erroDoLinkDeLogin() ? "config" : "hoje";
  const { renderTab, obterTabAtual, abaEstaNaFrente } = renderShell(db, { abaInicial });
  verificarEEnviarLembretes(db).catch((err) => console.error("Falha ao verificar lembretes:", err));

  // Sincronização sozinha: ao abrir, ao voltar pro app e ao recuperar o sinal
  // (no máximo 1x por minuto, fora o toque no ícone). Se chegou algo novo do
  // servidor e a aba está à vista, redesenha pra mostrar — sem mexer numa
  // tela de treino/cardio em andamento.
  if (supabaseConfigurado()) {
    let ultimaSync = 0;
    // Adaptação do Noah: baixa toda vez que o app volta, mesmo com envio pendente.
    // Os exercícios dele vêm antes: a adaptação pode usar um que acabou de chegar.
    const buscarAdaptacao = () => baixarExerciciosNoah(db)
      .catch((err) => { console.error("Falha ao baixar exercícios do Noah:", err); return false; })
      .then(async (exerciciosMudaram) => {
        // Imagem não segura a adaptação: o treino do dia aparece antes.
        receberImagensNoah(db)
          .then((novas) => ((novas.length > 0 || exerciciosMudaram) ? religarImagensExercicios(db) : []))
          .catch((err) => console.error("Falha ao receber imagens do Noah:", err));
        return (await baixarAdaptacoes(db, obterDataLocal())) || exerciciosMudaram;
      })
      .then((mudou) => {
        if (!mudou) return;
        window.dispatchEvent(new Event("adaptacao-mudou"));
        if (abaEstaNaFrente()) renderTab(obterTabAtual());
      })
      .catch((err) => console.error("Falha ao baixar a adaptação do Noah:", err));
    const sincronizar = async ({ forcar = false } = {}) => {
      buscarAdaptacao();
      if (!forcar && Date.now() - ultimaSync < 60 * 1000) return;
      ultimaSync = Date.now();
      const { recebidos } = await sincronizarTudo(db, {
        aposPull: () => trazerRevisoesDoRepositorio(db).catch((err) => console.error("Falha ao atualizar a ficha:", err)),
      });
      if (recebidos > 0 && abaEstaNaFrente()) renderTab(obterTabAtual());
    };
    montarIndicadorSync({ aoTocar: () => sincronizar({ forcar: true }) });
    sincronizar({ forcar: true });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sincronizar(); });
    window.addEventListener("online", () => sincronizar({ forcar: true }));
  }

  // Lembrete de treino: diferente dos outros, depende da hora — então
  // checa na abertura, ao voltar pro app e a cada 5 min com ele aberto.
  const checarLembreteTreino = () => verificarLembreteTreino(db).catch((err) => console.error("Falha no lembrete de treino:", err));
  checarLembreteTreino();
  setInterval(checarLembreteTreino, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checarLembreteTreino(); });

  // Dispara uma vez por abertura do app (não por troca de aba), com o que
  // ainda não foi respondido hoje. Reaparece na próxima abertura enquanto
  // sobrar pergunta, e recomeça sozinho quando o registro do dia muda à
  // meia-noite — não precisa de nenhum agendamento, só de ler a data local.
  const hoje = obterDataLocal();
  const [habitoHoje, checkinHoje, seriesDeHoje] = await Promise.all([getHabito(db, hoje), getCheckin(db, hoje), getSeriesDoDia(db, hoje)]);
  // "Como foi a sessão?" só depois de finalizar. O que ficou sem resposta
  // ontem é perguntado hoje, antes de qualquer treino.
  const aberto = treinoDeHoje({
    seriesDeHoje, marcador: await getTreinoAberto(db), ficha: await getFicha(db),
    registroSequencia: await getUltimoDiaRegistrado(db), hoje,
  });
  const treinouHoje = seriesDeHoje.length > 0 && !aberto?.emAndamento;
  let checkinPendente = { data: hoje, checkin: checkinHoje, treinou: treinouHoje };
  if (seriesDeHoje.length === 0) {
    const ontem = obterDataLocal(-1);
    const [checkinOntem, seriesDeOntem] = await Promise.all([getCheckin(db, ontem), getSeriesDoDia(db, ontem)]);
    checkinPendente = { data: ontem, checkin: checkinOntem, treinou: seriesDeOntem.length > 0, deOntem: true };
  }
  // Chegando pelo link do e-mail, a tela da senha nova é o que importa: o
  // popup por cima escondia ela (visto em 29/09/2026).
  if (veioDoLinkDeNovaSenha() || erroDoLinkDeLogin()) return;
  montarPopupPerguntasDiarias(db, hoje, habitoHoje, checkinPendente.checkin, checkinPendente.treinou, {
    dataCheckin: checkinPendente.data,
    deOntem: checkinPendente.deOntem,
    // Sem isso, os chips de hábito e o readiness score na tela por trás do
    // popup ficavam com os valores de antes das respostas até a pessoa dar
    // reload — as respostas salvavam certinho no banco, só a tela que não
    // sabia que precisava se redesenhar.
    aoFechar: () => { if (abaEstaNaFrente()) renderTab(obterTabAtual()); },
  }).catch((err) => console.error("Falha ao montar o popup de perguntas diárias:", err));
}

// Atualização sozinha: o PWA do iPhone fica dias aberto em segundo plano.
// Procura versão nova toda vez que o app volta e recarrega quando ela assume,
// nunca no meio de um treino ou cardio.
async function registrarServiceWorker() {
  const jaTinha = Boolean(navigator.serviceWorker.controller);
  let pendente = false;
  const recarregarSePuder = () => {
    if (pendente && !document.querySelector(".tela-execucao, .tela-fila, .tela-cardio")) location.reload();
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!jaTinha) return;
    pendente = true;
    recarregarSePuder();
  });
  const registro = await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    recarregarSePuder();
    registro.update().catch(() => {});
  });
}

function obterDataLocal(deslocamentoDias = 0) {
  const agora = new Date();
  agora.setDate(agora.getDate() + deslocamentoDias);
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
}

// Limitação real de PWA sem servidor de push: isso só dispara enquanto o
// app está aberto (ou é reaberto), nunca com o app fechado em background —
// documentado em js/lib/notificacoes.js. Verifica no máximo 1x/dia (marcador
// em config) pra não repetir notificação a cada troca de aba.
async function verificarEEnviarLembretes(db) {
  if (!permissaoConcedida()) return;

  const hoje = obterDataLocal();
  const marcador = await get(db, "config", "lembretesEnviadosEm");
  if (marcador?.valor === hoje) return;

  const [habitoHoje, medidas, perfil] = await Promise.all([
    getHabito(db, hoje),
    getMedidas(db),
    get(db, "perfil", "1.0"),
  ]);

  if (deveLembrarCreatina(habitoHoje)) {
    await mostrarNotificacao("Creatina hoje?", { body: "Ainda não marcada — um toque em Início pra registrar.", tag: "lembrete-creatina" });
  }

  const ultimaMedida = medidas.length > 0 ? [...medidas].sort((a, b) => b.data.localeCompare(a.data))[0].data : undefined;
  if (deveLembrarFotosMedidas(ultimaMedida, hoje)) {
    await mostrarNotificacao("Hora da foto/medida de cintura", { body: "Já fazem 2 semanas ou mais desde o último registro.", tag: "lembrete-medidas" });
  }

  if (perfil?.fase) {
    const dataInicioFase = perfil.fase.historico?.at(-1)?.data ?? perfil.dataAtualizacao;
    const dataReavaliacao = perfil.fase.dataReavaliacao ?? calcularDataReavaliacaoSugerida(dataInicioFase);
    if (devePedirReavaliacaoFase(dataReavaliacao, hoje)) {
      await mostrarNotificacao("Hora de reavaliar a fase", { body: `Confira a tendência das últimas semanas antes de decidir sobre a fase "${perfil.fase.atual}".`, tag: "lembrete-fase" });
    }
  }

  await put(db, "config", { chave: "lembretesEnviadosEm", valor: hoje });
}

async function verificarLembreteTreino(db) {
  if (!permissaoConcedida()) return;
  const hoje = obterDataLocal();
  const agora = new Date();
  const [config, marcador, seriesDeHoje] = await Promise.all([
    get(db, "config", "lembreteTreino"),
    get(db, "config", "lembreteTreinoEnviadoEm"),
    getSeriesDoDia(db, hoje),
  ]);
  const deve = deveLembrarTreino({
    config: config?.valor,
    agoraHHMM: `${String(agora.getHours()).padStart(2, "0")}:${String(agora.getMinutes()).padStart(2, "0")}`,
    diaSemana: agora.getDay(),
    treinouHoje: seriesDeHoje.length > 0,
    jaLembradoHoje: marcador?.valor === hoje,
  });
  if (!deve) return;
  await mostrarNotificacao("Hora do treino", { body: "Ainda não tem série registrada hoje. Pouco tempo? Use o treino rápido na fila.", tag: "lembrete-treino" });
  await put(db, "config", { chave: "lembreteTreinoEnviadoEm", valor: hoje });
}

function renderShell(db, { abaInicial = "hoje" } = {}) {
  const content = document.getElementById("tab-content");
  const tabs = document.querySelectorAll("#tab-bar button");
  let tabAtual = "hoje";

  if (!document.querySelector(".widget-flutuante")) {
    document.body.appendChild(montarWidgetFlutuante());
  }

  // Abre a tela de cardio já preparada pra minimizar: se a pessoa fechar
  // com o cronômetro rodando, ele não para — vira a bolha flutuante
  // (js/lib/timerFlutuante.js), que sobrevive a qualquer troca de aba
  // porque mora fora de #tab-content. Tocar na bolha reabre esta mesma
  // tela de onde parou, contando pelo relógio de parede (não perde tempo
  // por causa do quanto demorou pra tocar de volta).
  function abrirTelaCardio(opcoes) {
    return trocarConteudo(content, () => montarTelaCardio(db, {
      ...opcoes,
      aoMinimizar: ({ rotulo, alvoTimestamp, duracaoTotalSegundos }) => {
        definirCronometroFlutuante({
          rotulo,
          alvoTimestamp,
          duracaoTotalSegundos,
          aoExpandir: () => {
            limparCronometroFlutuante();
            const restanteInicialSegundos = Math.max(0, Math.round((alvoTimestamp - Date.now()) / 1000));
            abrirTelaCardio({ ...opcoes, restanteInicialSegundos });
          },
        });
      },
    }), { direcao: "avancar" });
  }

  // Minimizar uma sessão de treino não reconstrói nada — só desanexa a raiz
  // dela do #tab-content (o timer/cronômetro dentro continua rodando
  // normalmente, presos ao closure de sessao.js/execucao.js, que nunca é
  // desmontado) e guarda a referência. Reanexar é literalmente devolver o
  // mesmo elemento pro lugar, exatamente como estava. Diferente do cardio,
  // isso não sobrevive o app fechar de verdade — só troca de aba dentro
  // dele, que já é o pedido original ("não consigo sair da tela").
  function abrirSessao(opcoes) {
    // Guarda a referência exata do nó devolvido por trocarConteudo — nunca
    // `content.firstElementChild`, que durante a animação de saída de uma
    // troca anterior pode ainda apontar pra tela velha (ela só sai do DOM
    // quando a spring termina).
    let rootSessaoRef = null;
    const promessa = trocarConteudo(content, () => montarFluxoSessao(db, {
      ...opcoes,
      onMinimizar: (infoTempo) => {
        if (!rootSessaoRef) return;
        rootSessaoRef.remove();
        // Se a bolha for tocada de volta antes da Home terminar de montar
        // (a leitura do banco dela é assíncrona), a Home não pode "vencer"
        // a corrida e aparecer por cima da sessão recém-reaberta — sem essa
        // flag, era exatamente isso que acontecia: a bolha reabria a
        // execução, e um instante depois a Home surgia por cima sozinha,
        // parecendo que o toque na bolha não tinha feito nada.
        let reaberta = false;
        definirCronometroFlutuante({
          rotulo: infoTempo.rotulo,
          alvoTimestamp: infoTempo.alvoTimestamp,
          inicioTimestamp: infoTempo.inicioTimestamp,
          duracaoTotalSegundos: infoTempo.duracaoTotalSegundos,
          aoExpandir: () => {
            reaberta = true;
            limparCronometroFlutuante();
            content.replaceChildren(rootSessaoRef);
            tabs.forEach((b) => b.classList.toggle("active", b.dataset.tab === "hoje"));
          },
        });
        // Sem isso #tab-content ficava vazio atrás da bolha — minimizar
        // devolve pra Início, que é o pedido original (poder mexer no
        // resto do app com o cronômetro rodando).
        renderTab("hoje").then(() => {
          if (reaberta) content.replaceChildren(rootSessaoRef);
        });
      },
    }), { direcao: "avancar" });
    promessa.then((elemento) => { rootSessaoRef = elemento; });
    return promessa;
  }

  const renderTabSemRegistro = async (tabName, direcao = "trocarAba") => {
    tabAtual = tabName;
    tabs.forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));

    try {
      if (tabName === "hoje") {
        await trocarConteudo(content, () => montarTelaTreino(db, {
          // "Ver mais" num cardio já registrado hoje: mostra o que foi
          // feito (tela de cardio em modo concluído), não a aba de treinos
          // — ir pra "divisao" era um resquício de quando essa tela ainda
          // não existia.
          onIrParaCardio: (cardioLogado) => trocarConteudo(content, () => montarTelaCardio(db, {
            hoje: obterDataLocal(),
            modalidade: cardioLogado.modalidade,
            registroExistente: cardioLogado,
            aoVoltar: () => renderTab("hoje", "voltar"),
          }), { direcao: "avancar" }),
          onComecarTreino: () => abrirSessao({
            onVoltarParaHoje: () => renderTab("hoje", "voltar"),
          }),
          onContinuarTreino: (dia) => abrirSessao({
            diaForcado: dia,
            retomar: true,
            onVoltarParaHoje: () => renderTab("hoje", "voltar"),
          }),
          onAbrirDia: (numero) => abrirSessao({
            diaForcado: numero,
            onVoltarParaHoje: () => renderTab("hoje", "voltar"),
          }),
          onAtividadeAdicionada: () => renderTab("hoje"),
          onAbrirVolei: () => trocarConteudo(content, () => montarTelaVolei(db, {
            aoVoltar: () => renderTab("hoje", "voltar"),
          }), { direcao: "avancar" }),
          onIniciarCardio: (cardio) => abrirTelaCardio({
            hoje: obterDataLocal(),
            modalidade: cardio.modalidade,
            duracaoMin: cardio.duracaoMin,
            aoVoltar: () => renderTab("hoje", "voltar"),
            aoConcluir: () => renderTab("hoje", "voltar"),
          }),
          // "Começar agora" na folha de nova atividade — mesma tela de
          // cronômetro do cardio prescrito, só que com mesmoDiaDeTreino:
          // false (é uma atividade avulsa, não o cardio do dia de treino).
          onIniciarAtividadeAgora: (atividade) => abrirTelaCardio({
            hoje: obterDataLocal(),
            modalidade: atividade.modalidade,
            duracaoMin: atividade.duracaoMinutos,
            mesmoDiaDeTreino: false,
            aoVoltar: () => renderTab("hoje", "voltar"),
            aoConcluir: () => renderTab("hoje", "voltar"),
          }),
        }), { direcao });
        return;
      }
      if (tabName === "config") {
        await trocarConteudo(content, () => montarTelaConfig(db, {
          onAbrirBiblioteca: () => trocarConteudo(content, () => montarTelaBiblioteca(db, { aoVoltar: () => renderTab("config", "voltar") }), { direcao: "avancar" }),
        }), { direcao });
        return;
      }
      if (tabName === "evolucao") {
        await trocarConteudo(content, () => montarTelaEvolucao(db, {
          onAbrirHistoricoTreinos: () => trocarConteudo(content, () => montarTelaHistoricoSessoes(db, {
            aoVoltar: () => renderTab("evolucao", "voltar"),
            origemLabel: "Evolução",
          }), { direcao: "avancar" }),
        }), { direcao });
        return;
      }
      if (tabName === "divisao") {
        await trocarConteudo(content, () => montarTelaDivisao(db, {
          onAbrirHistoricoTreinos: () => trocarConteudo(content, () => montarTelaHistoricoSessoes(db, {
            aoVoltar: () => renderTab("divisao", "voltar"),
            origemLabel: "Treinos",
          }), { direcao: "avancar" }),
        }), { direcao });
        return;
      }
      if (tabName === "dieta") {
        await trocarConteudo(content, () => montarTelaDieta(db), { direcao });
        return;
      }
      await trocarConteudo(content, () => criarMensagem(`Tela "${tabName}" ainda não implementada (vem depois).`), { direcao });
    } catch (err) {
      console.error(`Falha ao renderizar a aba "${tabName}":`, err);
      await trocarConteudo(content, () => criarMensagem("Não foi possível carregar esta tela. Tente novamente ou importe seu último backup nas Configurações."), { direcao });
    }
  };

  // A tela da própria aba que está na frente. Cardio, sessão e afins abrem
  // por cima sem passar por renderTab — e o popup de perguntas só pode
  // redesenhar a aba se ela ainda for o que está na tela. Sem essa checagem,
  // fechar o popup com o cardio aberto trocava o cardio pela Início e ele
  // sumia (continuava contando escondido, sem bolha).
  let telaDaAba = null;
  const renderTab = async (tabName, direcao) => {
    await renderTabSemRegistro(tabName, direcao);
    telaDaAba = content.lastElementChild;
  };
  const abaEstaNaFrente = () => telaDaAba != null && content.lastElementChild === telaDaAba;

  tabs.forEach((button) => {
    button.addEventListener("click", () => { renderTab(button.dataset.tab); });
  });

  const primeiraTela = renderTab(abaInicial);

  // Recupera um cardio que estava rodando quando o sistema fechou o app de
  // verdade — no iPhone basta sair pro TikTok e esperar um pouco. O
  // progresso está em js/data/cardioEmAndamento.js; aqui ele volta pra tela.
  (async () => {
    const emAndamento = await getCardioEmAndamento(db).catch(() => null);
    if (!emAndamento) return;
    // Outro dia, ou registro corrompido (sem horário de fim válido): não
    // tem o que recuperar.
    if (emAndamento.hoje !== obterDataLocal() || !Number.isFinite(emAndamento.alvoTimestamp)) {
      await limparCardioEmAndamento(db).catch(() => {});
      return;
    }
    // Restante calculado na hora de abrir, não na hora que o app subiu —
    // senão tocar na bolha minutos depois voltava o relógio pra trás.
    const opcoesCardio = () => ({
      hoje: emAndamento.hoje,
      modalidade: emAndamento.modalidade,
      // Duração com os ±1 min que a pessoa tenha usado, não só a prescrita.
      duracaoMin: emAndamento.duracaoTotalSegundos ? emAndamento.duracaoTotalSegundos / 60 : emAndamento.duracaoMin,
      mesmoDiaDeTreino: emAndamento.mesmoDiaDeTreino,
      restanteInicialSegundos: Math.round((emAndamento.alvoTimestamp - Date.now()) / 1000),
      aoVoltar: () => renderTab("hoje", "voltar"),
      aoConcluir: () => renderTab("hoje", "voltar"),
    });
    const aindaRodando = emAndamento.alvoTimestamp > Date.now();

    // Tinha sido minimizado de propósito (bolha) e ainda está rodando: volta
    // do mesmo jeito. Também cai aqui quando o app abriu em outra aba (link
    // de senha nova) — a bolha não tampa nada.
    if (aindaRodando && (emAndamento.minimizado || abaInicial !== "hoje")) {
      definirCronometroFlutuante({
        rotulo: emAndamento.rotulo,
        alvoTimestamp: emAndamento.alvoTimestamp,
        duracaoTotalSegundos: emAndamento.duracaoTotalSegundos,
        aoExpandir: () => {
          limparCronometroFlutuante();
          abrirTelaCardio(opcoesCardio());
        },
      });
      return;
    }
    if (abaInicial !== "hoje") return; // terminou: oferece na próxima abertura

    // Estava na tela do cardio: volta direto pra ela, rodando. E se o tempo
    // acabou com o app fechado, abre já como concluído pra só marcar a
    // intensidade e registrar — antes isso era descartado em silêncio, e o
    // cardio feito sumia.
    await primeiraTela.catch(() => {});
    abrirTelaCardio(opcoesCardio());
  })();

  return { renderTab, obterTabAtual: () => tabAtual, abaEstaNaFrente };
}

bootstrap().catch((err) => {
  console.error("Falha ao iniciar o app:", err);
  const content = document.getElementById("tab-content");
  content.textContent = "Não foi possível carregar seus dados. Tente importar seu último backup JSON nas Configurações.";
});
