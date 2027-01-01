// js/screens/config.js
import { exportarTudo, importarTudo, historicoParaCsv, observacoesTreinoParaMarkdown } from "../data/exportImport.js";
import { getObservacoesTreino } from "../data/observacoesTreino.js";
import { getAll, get, put } from "../data/db.js";
import { getEquipamento, salvarEquipamento } from "../data/equipamento.js";
import { getApiKey, getModelo } from "../ai/gemini.js";
import { salvarGeminiApiKey, salvarGeminiModelo } from "../data/chavesApi.js";
import {
  getUrl, getAnonKey, salvarCredenciais, isConfigured,
  cadastrar, entrar, entrarComGoogle, sair, getUsuario,
  pedirLinkDeNovaSenha, definirNovaSenha, veioDoLinkDeNovaSenha, erroDoLinkDeLogin, entrarComLinkDoEmail,
} from "../data/supabaseClient.js";
import { flushSyncQueue, pullFromSupabase, pendentesNaFila, initAutoSync, sincronizarTudo } from "../data/sync.js";
import { listarPerfisDisponiveis, semearPerfilNomeado, trazerRevisoesDoRepositorio } from "../data/seed.js";
import { getMedidas } from "../data/medidas.js";
import { calcularDataReavaliacaoSugerida, devePedirReavaliacaoFase, deveLembrarFotosMedidas, LEMBRETE_TREINO_PADRAO } from "../engine/lembretes.js";
import { statusPermissao, pedirPermissaoNotificacao } from "../lib/notificacoes.js";
import { limparCronometroFlutuante } from "../lib/timerFlutuante.js";
import { limparCardioEmAndamento } from "../data/cardioEmAndamento.js";
import { registrarDiaDaSessao, determinarDiaDeHoje, getDiasVolei, salvarDiasVolei } from "../data/sequenciaSemanal.js";
import { diasDaFicha, obterDiaPorNumero, temAgenda } from "../engine/sequenciaSemanal.js";
import { TEMAS_VALIDOS, obterTemaSalvo, salvarTema } from "../lib/tema.js";
import { getFicha, getInicioDoBloco, definirInicioDoBloco } from "../data/ficha.js";
import { calcularSemanaDoBloco, inicioParaDeloadAgora, descreverSemana, DURACAO_BLOCO_SEMANAS, SEMANA_DELOAD } from "../engine/fichaFixa.js";
import { confirmarAcao } from "./confirmarAcao.js";

export async function montarTelaConfig(db, { onAbrirBiblioteca } = {}) {
  const root = document.createElement("div");
  root.className = "tela-config";

  const header = document.createElement("header");
  header.className = "top";
  header.innerHTML = `<div><div class="date-label">Configurações</div><div class="day-title">Config</div></div>`;
  root.appendChild(header);

  const main = document.createElement("main");
  root.appendChild(main);

  main.appendChild(criarSecaoAparencia());

  main.appendChild(criarLinkAcao("Biblioteca de exercícios", () => {
    if (onAbrirBiblioteca) onAbrirBiblioteca();
  }));

  main.appendChild(criarLinkAcao("Exportar backup (JSON)", async () => {
    const backup = await exportarTudo(db);
    baixarArquivo(`backup-app-treino-${dataDeHoje()}.json`, JSON.stringify(backup, null, 2), "application/json");
  }));

  main.appendChild(criarLinkAcao("Exportar histórico (CSV)", async () => {
    const historicoSeries = await getAll(db, "historicoSeries");
    baixarArquivo(`historico-${dataDeHoje()}.csv`, historicoParaCsv(historicoSeries), "text/csv");
  }));

  main.appendChild(criarLinkAcao("Exportar observações de treino (.md)", async () => {
    // Sem data no nome de propósito — é um log corrido (todas as
    // observações, não só as de hoje), então cada exportação deve
    // sobrescrever o mesmo arquivo ao salvar na mesma pasta, não acumular.
    const observacoes = await getObservacoesTreino(db);
    baixarArquivo("observacoes-treino.md", observacoesTreinoParaMarkdown(observacoes), "text/markdown");
  }));

  main.appendChild(criarSecaoBolhaFlutuante(db));
  main.appendChild(await criarSecaoDiaDoCiclo(db));
  main.appendChild(await criarSecaoBlocoDeTreino(db));
  main.appendChild(await criarSecaoPerfil(db));
  main.appendChild(await criarSecaoEquipamento(db));
  main.appendChild(await criarSecaoSupabase(db));
  main.appendChild(criarSecaoGemini(db));
  main.appendChild(await criarSecaoLembretes(db));
  main.appendChild(await criarSecaoSugestoes(db));

  const importCard = document.createElement("section");
  importCard.className = "exercise-card";
  importCard.innerHTML = `
    <div class="exercise-head"><div class="exercise-name">Importar backup (JSON)</div></div>
    <div class="sets" style="padding: 0 18px 18px;">
      <input type="file" accept="application/json" class="import-input" style="width:100%; color:var(--ink);" />
      <div class="prev-hint import-status"></div>
    </div>
  `;
  const input = importCard.querySelector(".import-input");
  const status = importCard.querySelector(".import-status");
  input.addEventListener("change", async () => {
    const arquivo = input.files[0];
    if (!arquivo) return;
    try {
      const texto = await arquivo.text();
      const backup = JSON.parse(texto);
      await importarTudo(db, backup);
      status.textContent = "Backup importado com sucesso. Recarregue o app para ver os dados.";
    } catch (err) {
      console.error("Falha ao importar backup:", err);
      status.textContent = "Não foi possível importar este arquivo — confirme que é um backup exportado por este app.";
    }
  });
  main.appendChild(importCard);

  return root;
}

const ROTULO_TEMA = { sistema: "Sistema", escuro: "Escuro", claro: "Claro" };

// Preferência de aparência (js/lib/tema.js) — fica em localStorage, não em
// IndexedDB: é do aparelho, não do treino, não faz sentido sincronizar nem
// entrar no backup.
function criarSecaoAparencia() {
  const card = document.createElement("section");
  card.className = "exercise-card";
  card.innerHTML = `
    <div class="exercise-head"><div class="exercise-name">Aparência</div></div>
    <div class="sets" style="padding:0 18px 18px;">
      <div class="tema-opcoes" style="display:flex; gap:8px;">
        ${TEMAS_VALIDOS.map((tema) => `<button type="button" class="swap-pill tema-btn" data-tema="${tema}" style="flex:1;">${ROTULO_TEMA[tema]}</button>`).join("")}
      </div>
    </div>
  `;

  const botoes = card.querySelectorAll(".tema-btn");
  const marcarSelecionado = (temaAtual) => {
    botoes.forEach((botao) => botao.classList.toggle("selecionada", botao.dataset.tema === temaAtual));
  };
  marcarSelecionado(obterTemaSalvo());
  botoes.forEach((botao) => {
    botao.addEventListener("click", () => {
      salvarTema(botao.dataset.tema);
      marcarSelecionado(botao.dataset.tema);
    });
  });

  return card;
}

// Botão de emergência: limpa a bolha do cronômetro flutuante (o estado em
// memória e o registro de cardio persistido) na hora, independente de
// qual seja a causa dela estar travada. Existe pra dar um jeito imediato
// de sair do problema sem depender de reinstalar o app ou esperar uma
// correção — ver commit "Corrige bolha travada em 00:00".
function criarSecaoBolhaFlutuante(db) {
  const card = document.createElement("section");
  card.className = "exercise-card";
  card.innerHTML = `
    <div class="exercise-head"><div class="exercise-name">Bolha do cronômetro travada?</div></div>
    <div class="sets" style="padding:0 18px 18px; display:flex; flex-direction:column; gap:8px;">
      <button type="button" class="swap-pill limpar-bolha-btn" style="width:100%;">Limpar bolha flutuante</button>
      <div class="prev-hint limpar-bolha-status"></div>
    </div>
  `;
  const status = card.querySelector(".limpar-bolha-status");
  card.querySelector(".limpar-bolha-btn").addEventListener("click", async () => {
    limparCronometroFlutuante();
    await limparCardioEmAndamento(db).catch(() => {});
    status.textContent = "Limpo — a bolha deve sumir agora.";
  });
  return card;
}

// "Qual dia do ciclo estou" fica só localmente (js/data/sequenciaSemanal.js
// → store "config") — de propósito nunca sincroniza (mesmo lugar guarda a
// chave da IA). Isso significa que reinstalar o app (ex.: pra forçar uma
// atualização no iOS) apaga esse ponteiro específico mesmo com o resto do
// progresso voltando certinho do Supabase — sem um jeito manual de corrigir,
// a pessoa fica presa no dia 1 até destravar sozinha treinando de novo.
async function criarSecaoDiaDoCiclo(db) {
  const hoje = dataDeHoje();
  const ficha = await getFicha(db);
  const diaAtual = await determinarDiaDeHoje(db, hoje);
  const nomeDoDia = (d) => (d.letra ? d.titulo : `Dia ${d.numero} — ${d.titulo}`);

  const card = document.createElement("section");
  card.className = "exercise-card";
  card.innerHTML = `
    <div class="exercise-head"><div class="exercise-name">${temAgenda(ficha) ? "Treino de hoje" : "Dia do ciclo"}</div></div>
    <div class="sets" style="padding:0 18px 18px; display:flex; flex-direction:column; gap:8px;">
      <div class="prev-hint" style="padding:0;">${temAgenda(ficha)
        ? `Cada treino tem dia certo na semana. Hoje o app mostra <b>${nomeDoDia(obterDiaPorNumero(diaAtual, ficha))}</b>. Quer fazer outro só hoje? Escolha abaixo; amanhã volta ao normal.`
        : `O app está te mostrando como "hoje" o <b>dia ${diaAtual}</b> — ${obterDiaPorNumero(diaAtual, ficha).titulo}. Se estiver errado (ex.: depois de reinstalar o app), corrija abaixo.`}</div>
      <div class="set-field">
        <label>${temAgenda(ficha) ? "Fazer hoje" : "Dia correto do ciclo"}
          <select class="dia-ciclo-select">
            ${diasDaFicha(ficha).map((d) => `<option value="${d.numero}"${d.numero === diaAtual ? " selected" : ""}>${nomeDoDia(d)}</option>`).join("")}
          </select>
        </label>
      </div>
      <button type="button" class="swap-pill dia-ciclo-salvar" style="width:100%;">Corrigir</button>
      <div class="prev-hint dia-ciclo-status" style="padding:0;"></div>
    </div>
  `;
  const status = card.querySelector(".dia-ciclo-status");
  card.querySelector(".dia-ciclo-salvar").addEventListener("click", async () => {
    const novoDia = Number(card.querySelector(".dia-ciclo-select").value);
    // concluido:false — corrige só qual dia é "hoje", não finge que a
    // sessão de hoje já foi feita.
    await registrarDiaDaSessao(db, novoDia, hoje, false, { manual: true });
    status.textContent = `Corrigido — hoje agora é: ${nomeDoDia(obterDiaPorNumero(novoDia, ficha))}.`;
  });
  card.appendChild(await criarSecaoDiasVolei(db));
  return card;
}

// Dias fixos de vôlei: a Início mostra o card do jogo, o treino do dia vem
// mais leve e pernas nunca cai no dia do jogo nem na véspera.
async function criarSecaoDiasVolei(db) {
  const NOMES = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  let dias = await getDiasVolei(db);
  const bloco = document.createElement("div");
  bloco.style.cssText = "padding:0 18px 18px; display:grid; gap:8px;";
  bloco.innerHTML = `<div class="exercise-name" style="font-size:0.9rem;">Dias de vôlei</div>
    <div class="prev-hint" style="padding:0;">Nesses dias a Início mostra o vôlei, o treino da academia vem mais leve e pernas nunca cai no dia do jogo nem na véspera.</div>
    <div class="dias-volei" style="display:flex; gap:6px; flex-wrap:wrap;"></div>`;
  const lista = bloco.querySelector(".dias-volei");
  NOMES.forEach((nome, numero) => {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "swap-pill";
    botao.textContent = nome;
    botao.classList.toggle("selecionada", dias.includes(numero));
    botao.setAttribute("aria-pressed", String(dias.includes(numero)));
    botao.addEventListener("click", async () => {
      dias = dias.includes(numero) ? dias.filter((d) => d !== numero) : [...dias, numero];
      await salvarDiasVolei(db, dias);
      botao.classList.toggle("selecionada", dias.includes(numero));
      botao.setAttribute("aria-pressed", String(dias.includes(numero)));
    });
    lista.appendChild(botao);
  });
  return bloco;
}

// Bloco de treino (auditoria 2026-09-24). A semana do mesociclo sai da data
// de início do bloco; antes ela travava na semana 5 e o app ficava em deload
// pra sempre, sem nenhum jeito de recomeçar. Agora o bloco (6 semanas + 1 de
// deload) recomeça sozinho, e aqui dá pra recomeçar na mão ou antecipar o
// deload quando os gatilhos aparecem.
async function criarSecaoBlocoDeTreino(db) {
  const hoje = dataDeHoje();
  const card = document.createElement("section");
  card.className = "exercise-card";
  card.innerHTML = `
    <div class="exercise-head"><div class="exercise-name">Bloco de treino</div></div>
    <div class="sets" style="padding:0 18px 18px; display:flex; flex-direction:column; gap:8px;">
      <div class="prev-hint bloco-status" style="padding:0;"></div>
      <button type="button" class="swap-pill bloco-recomecar" style="width:100%;">Recomeçar bloco (semana 1)</button>
      <button type="button" class="swap-pill bloco-deload" style="width:100%;">Fazer deload agora</button>
    </div>
  `;
  const status = card.querySelector(".bloco-status");

  async function atualizar() {
    const inicio = await getInicioDoBloco(db);
    const semana = calcularSemanaDoBloco(inicio, hoje);
    status.textContent = inicio
      ? `Semana ${semana} de ${DURACAO_BLOCO_SEMANAS} (${descreverSemana(semana, (await getFicha(db))?.mesociclo)}). Depois da semana ${SEMANA_DELOAD} (deload) o bloco recomeça sozinho.`
      : "O bloco começa no primeiro treino que você abrir.";
    card.querySelector(".bloco-deload").disabled = semana === SEMANA_DELOAD;
  }
  await atualizar();

  card.querySelector(".bloco-recomecar").addEventListener("click", async () => {
    const confirmou = await confirmarAcao({
      titulo: "Recomeçar o bloco?",
      mensagem: "Hoje vira a semana 1 (entrada: RIR um pouco mais alto e sem falha). As cargas e o histórico não mudam.",
      textoConfirmar: "Recomeçar",
    });
    if (!confirmou) return;
    await definirInicioDoBloco(db, hoje);
    await atualizar();
  });
  card.querySelector(".bloco-deload").addEventListener("click", async () => {
    const confirmou = await confirmarAcao({
      titulo: "Fazer deload agora?",
      mensagem: "Esta semana vira o deload: metade das séries, mesma carga, RIR mais alto. Use quando o desempenho cair em vários exercícios, houver dor articular ou cansaço acumulado. Depois de 7 dias o bloco recomeça na semana 1.",
      textoConfirmar: "Começar deload",
    });
    if (!confirmou) return;
    await definirInicioDoBloco(db, inicioParaDeloadAgora(hoje));
    await atualizar();
  });
  return card;
}

function criarLinkAcao(texto, aoClicar) {
  const card = document.createElement("section");
  card.className = "exercise-card";
  const head = document.createElement("div");
  head.className = "exercise-head";
  head.innerHTML = `<div class="exercise-name"></div><button class="swap-pill" type="button">Abrir</button>`;
  head.querySelector(".exercise-name").textContent = texto;
  head.querySelector(".swap-pill").addEventListener("click", aoClicar);
  card.appendChild(head);
  return card;
}

function baixarArquivo(nomeArquivo, conteudo, tipo) {
  const blob = new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  link.click();
  URL.revokeObjectURL(url);
}

// Sincronização automática com o Supabase — o app funciona 100% sem isso
// configurado (regra permanente do projeto: sem sinal não pode travar o
// registro de treino). Esta seção só existe pra quem quiser backup na nuvem
// e uso em mais de um aparelho.
async function criarSecaoSupabase(db) {
  const card = document.createElement("section");
  card.className = "exercise-card";
  card.innerHTML = `
    <div class="exercise-head"><div class="exercise-name">Sincronização (Supabase)</div></div>
    <div class="sets" style="padding:0 18px 18px; display:flex; flex-direction:column; gap:14px;">
      <div class="prev-hint">
        Guarda uma cópia de tudo na nuvem e mantém o app igual em mais de um aparelho.
        O app continua funcionando 100% sem isso — o banco local é sempre a fonte principal,
        isto aqui só replica.
      </div>

      <details class="creds-avancado">
        <summary>Usar outro projeto Supabase (avançado)</summary>
        <form class="creds-form" style="display:grid; gap:10px; margin-top:10px;">
          <div class="set-field">
            <label>URL do projeto Supabase<input name="url" type="text" placeholder="https://xxxx.supabase.co" /></label>
          </div>
          <div class="set-field">
            <label>Chave anon (pública) do projeto<input name="anonKey" type="password" autocomplete="off" /></label>
          </div>
          <button type="submit" class="swap-pill">Salvar credenciais</button>
        </form>
      </details>

      <div class="auth-secao"></div>
      <div class="escolha-perfil-secao"></div>

      <div class="prev-hint sync-status"></div>
      <button type="button" class="swap-pill sync-agora-btn">Sincronizar agora</button>
    </div>
  `;

  const formCreds = card.querySelector(".creds-form");
  formCreds.url.value = getUrl();
  formCreds.anonKey.value = getAnonKey();

  const authSecao = card.querySelector(".auth-secao");
  const escolhaPerfilSecao = card.querySelector(".escolha-perfil-secao");
  const status = card.querySelector(".sync-status");
  const botaoSync = card.querySelector(".sync-agora-btn");

  // Seletor de perfil "estilo Netflix": aparece só quando a conta que acabou
  // de logar não trouxe nada do servidor (recebidos === 0) — sinal de que é
  // a primeira vez que essa conta é usada. Escolher troca perfil/protocolo/
  // ficha/dietaBase pelos arquivos do perfil escolhido (data/perfis.json) e
  // sobe isso pra nuvem, sem precisar exportar/importar backup manualmente.
  async function montarEscolhaDePerfil() {
    let perfis;
    try {
      perfis = await listarPerfisDisponiveis();
    } catch (err) {
      console.error("Falha ao listar perfis disponíveis:", err);
      return;
    }
    escolhaPerfilSecao.innerHTML = `
      <div class="prev-hint">Conta nova — qual perfil de treino é este aparelho?</div>
      <div class="escolha-perfil-botoes" style="display:flex; gap:8px; flex-wrap:wrap;"></div>
    `;
    const botoesEl = escolhaPerfilSecao.querySelector(".escolha-perfil-botoes");
    perfis.forEach((perfil) => {
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className = "swap-pill";
      botao.textContent = perfil.nome;
      botao.addEventListener("click", async () => {
        botao.disabled = true;
        status.textContent = `Aplicando o perfil de ${perfil.nome}...`;
        try {
          await semearPerfilNomeado(db, perfil.id);
          await flushSyncQueue(db);
          escolhaPerfilSecao.innerHTML = "";
        } catch (err) {
          console.error("Falha ao aplicar o perfil escolhido:", err);
          status.textContent = "Não foi possível aplicar este perfil. Tente novamente.";
          botao.disabled = false;
          return;
        }
        await atualizarStatus();
      });
      botoesEl.appendChild(botao);
    });
  }

  async function atualizarStatus() {
    if (!isConfigured()) {
      status.textContent = "Configure a URL e a chave acima pra ativar.";
      botaoSync.style.display = "none";
      return;
    }
    const usuario = await getUsuario();
    const pendentes = await pendentesNaFila(db);
    botaoSync.style.display = usuario ? "" : "none";
    if (!usuario) {
      status.textContent = "Configurado, mas sem login — entre abaixo pra começar a sincronizar.";
    } else if (pendentes > 0) {
      status.textContent = `${usuario.email} · ${pendentes} alteração${pendentes > 1 ? "ões" : ""} aguardando envio.`;
    } else {
      status.textContent = `${usuario.email} · tudo sincronizado.`;
    }
  }

  function montarFormAuth() {
    authSecao.innerHTML = `
      <button type="button" class="swap-pill google-btn" style="width:100%;">Entrar com Google</button>
      <div class="prev-hint" style="text-align:center; margin:6px 0 0;">No iPhone, com o app instalado na tela de início, prefira e-mail e senha: o Google termina o login no Safari, não no app.</div>
      <div class="prev-hint" style="text-align:center; margin:8px 0;">ou com e-mail e senha</div>
      <form class="auth-form" style="display:grid; gap:10px;">
        <div class="set-field">
          <label>E-mail<input name="email" type="email" autocomplete="username" /></label>
        </div>
        <div class="set-field">
          <label>Senha<input name="senha" type="password" autocomplete="current-password" /></label>
        </div>
        <div style="display:flex; gap:8px;">
          <button type="submit" class="swap-pill entrar-btn" style="flex:1;">Entrar</button>
          <button type="button" class="swap-pill cadastrar-btn" style="flex:1;">Criar conta</button>
        </div>
        <button type="button" class="pular-treino-btn esqueci-btn" style="margin:0 auto;">Esqueci a senha</button>
        <div class="prev-hint auth-erro"></div>
      </form>
      <div class="colar-link" style="display:grid; gap:8px; margin-top:12px;">
        <div class="prev-hint" style="padding:0;"><b>Recebeu o e-mail?</b> <b>Toque no link</b> (sem segurar o dedo: no iPhone, segurar abre uma prévia que já gasta o link). Ele abre o app no Safari na tela da senha nova. Crie a senha lá e depois entre aqui com o e-mail e a senha. Se a página abrir mas não pedir a senha, copie o endereço da barra do Safari e cole abaixo.</div>
        <div class="set-field"><label>Link do e-mail<textarea class="link-email" rows="2" placeholder="cole aqui o link inteiro"></textarea></label></div>
        <button type="button" class="swap-pill entrar-link-btn" style="width:100%;">Entrar com o link</button>
        <div class="prev-hint colar-msg" style="padding:0;"></div>
      </div>
    `;
    const colarMsg = authSecao.querySelector(".colar-msg");
    authSecao.querySelector(".entrar-link-btn").addEventListener("click", async () => {
      const texto = authSecao.querySelector(".link-email").value;
      if (!texto.trim()) {
        colarMsg.textContent = "Cole o link do e-mail no campo acima primeiro.";
        return;
      }
      colarMsg.textContent = "Entrando...";
      try {
        const { recuperacao } = await entrarComLinkDoEmail(texto);
        colarMsg.textContent = "";
        if (recuperacao) montarFormNovaSenha();
        else await aposLogin();
      } catch (err) {
        colarMsg.textContent = err.message ?? "Não foi possível entrar com esse link.";
      }
    });
    const formAuth = authSecao.querySelector(".auth-form");
    const erro = authSecao.querySelector(".auth-erro");
    const erroDoLink = erroDoLinkDeLogin();
    if (erroDoLink) {
      erro.textContent = erroDoLink;
      mostrarNoTopo(formAuth);
    }

    authSecao.querySelector(".esqueci-btn").addEventListener("click", async () => {
      const email = formAuth.email.value.trim();
      if (!email) {
        erro.textContent = "Digite o seu e-mail no campo acima e toque em \"Esqueci a senha\" de novo.";
        formAuth.email.focus();
        return;
      }
      erro.textContent = "Enviando o link...";
      try {
        await pedirLinkDeNovaSenha(email);
        erro.textContent = `Pronto: mandamos um link pra ${email} (veja também o spam). Toque nele uma vez só, sem segurar o dedo — abre a tela da senha nova no Safari. O Supabase manda no máximo 2 e-mails por hora.`;
      } catch (err) {
        erro.textContent = err.message ?? "Não foi possível mandar o link.";
      }
    });

    // signInWithOAuth redireciona a página inteira pro Google e volta —
    // não há nada pra atualizar aqui depois do clique, só tratar se o
    // Supabase recusar antes mesmo de redirecionar (provider Google
    // desativado, por exemplo).
    authSecao.querySelector(".google-btn").addEventListener("click", async () => {
      erro.textContent = "";
      try {
        await entrarComGoogle();
      } catch (err) {
        erro.textContent = err.message ?? "Não foi possível entrar com Google.";
      }
    });

    formAuth.addEventListener("submit", async (event) => {
      event.preventDefault();
      erro.textContent = "Entrando...";
      try {
        await entrar(formAuth.email.value.trim(), formAuth.senha.value);
        erro.textContent = "";
        await aposLogin();
      } catch (err) {
        erro.textContent = err.message ?? "Não foi possível entrar.";
      }
    });

    authSecao.querySelector(".cadastrar-btn").addEventListener("click", async () => {
      erro.textContent = "Criando conta...";
      try {
        await cadastrar(formAuth.email.value.trim(), formAuth.senha.value);
        erro.textContent = "Conta criada. Se o projeto exigir confirmação por e-mail, confirme antes de entrar.";
      } catch (err) {
        erro.textContent = err.message ?? "Não foi possível criar a conta.";
      }
    });
  }

  // Chegou pelo link de "esqueci a senha": a sessão de recuperação já está
  // aberta, falta a pessoa escolher a senha nova.
  function montarFormNovaSenha() {
    authSecao.innerHTML = `
      <form class="nova-senha-form" style="display:grid; gap:10px;">
        <div class="prev-hint" style="padding:0;"><b>Crie a sua senha nova.</b> Depois é só usar o e-mail e essa senha pra entrar, aqui ou no app instalado.</div>
        <div class="set-field">
          <label>Senha nova<input name="senha" type="password" autocomplete="new-password" minlength="6" /></label>
        </div>
        <div class="set-field">
          <label>Repita a senha nova<input name="confirmacao" type="password" autocomplete="new-password" minlength="6" /></label>
        </div>
        <button type="submit" class="swap-pill" style="width:100%; background:var(--accent); color:var(--accent-ink);">Salvar senha nova</button>
        <div class="prev-hint nova-senha-msg" style="padding:0;"></div>
      </form>
    `;
    const form = authSecao.querySelector(".nova-senha-form");
    const msg = authSecao.querySelector(".nova-senha-msg");
    // A seção de login fica no fim da Config: sem rolar até ela, quem chega
    // pelo link só via o topo da página e achava que o link "não fez nada".
    mostrarNoTopo(form, form.senha);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (form.senha.value.length < 6) {
        msg.textContent = "A senha precisa ter pelo menos 6 caracteres.";
        return;
      }
      if (form.senha.value !== form.confirmacao.value) {
        msg.textContent = "As duas senhas não são iguais.";
        return;
      }
      msg.textContent = "Salvando...";
      try {
        await definirNovaSenha(form.senha.value);
        msg.textContent = "Senha trocada! Se você está no Safari, volte pro app instalado e entre com o e-mail e essa senha.";
        await aposLogin();
      } catch (err) {
        msg.textContent = `Não deu pra trocar a senha (${err.message ?? "erro"}). Peça um novo link em "Esqueci a senha".`;
      }
    });
  }

  function montarBotaoSair(usuario) {
    authSecao.innerHTML = "";
    const linha = document.createElement("div");
    linha.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:10px;";
    linha.innerHTML = `<span>Conectado como <b>${usuario.email}</b></span>`;
    const botaoSair = document.createElement("button");
    botaoSair.type = "button";
    botaoSair.className = "swap-pill";
    botaoSair.textContent = "Sair";
    botaoSair.addEventListener("click", async () => {
      await sair();
      montarFormAuth();
      await atualizarStatus();
    });
    linha.appendChild(botaoSair);
    authSecao.appendChild(linha);
    // Trocar a senha sem e-mail: útil quando a conta já está aberta (ex.: no
    // Safari, depois de um link) e o limite de e-mails do Supabase estourou.
    const botaoSenha = document.createElement("button");
    botaoSenha.type = "button";
    botaoSenha.className = "pular-treino-btn";
    botaoSenha.style.margin = "10px auto 0";
    botaoSenha.textContent = "Criar ou trocar a senha";
    botaoSenha.addEventListener("click", () => montarFormNovaSenha());
    authSecao.appendChild(botaoSenha);
  }

  // Primeiro login num aparelho novo: puxa tudo que já existe no servidor
  // antes de ativar o envio automático, senão o dispositivo vazio empurraria
  // "apagar tudo" pro servidor por engano.
  async function aposLogin() {
    status.textContent = "Trazendo dados do servidor...";
    const { recebidos } = await pullFromSupabase(db);
    initAutoSync(db);
    // O servidor pode ter ficha/protocolo/catálogo de antes das últimas
    // revisões: volta pra atual (e isso sobe pro servidor pela fila).
    await trazerRevisoesDoRepositorio(db).catch((err) => console.error("Falha ao atualizar a ficha:", err));
    await flushSyncQueue(db);
    const usuario = await getUsuario();
    if (usuario) montarBotaoSair(usuario);
    // recebidos === 0 é o sinal de conta nova: nada nesta conta foi
    // sincronizado antes, então o que está local ainda é só o perfil
    // padrão auto-semeado — a pessoa escolhe o dela em vez de ficar com ele.
    if (recebidos === 0) await montarEscolhaDePerfil();
    await atualizarStatus();
  }

  formCreds.addEventListener("submit", async (event) => {
    event.preventDefault();
    salvarCredenciais(formCreds.url.value.trim(), formCreds.anonKey.value.trim());
    montarFormAuth();
    await atualizarStatus();
  });

  botaoSync.addEventListener("click", async () => {
    status.textContent = "Sincronizando...";
    await sincronizarTudo(db, {
      aposPull: () => trazerRevisoesDoRepositorio(db).catch((err) => console.error("Falha ao atualizar a ficha:", err)),
    });
    await atualizarStatus();
  });

  if (isConfigured()) {
    const usuario = await getUsuario();
    if (veioDoLinkDeNovaSenha() && usuario) montarFormNovaSenha();
    else if (usuario) montarBotaoSair(usuario);
    else {
      montarFormAuth();
      if (veioDoLinkDeNovaSenha()) {
        const aviso = authSecao.querySelector(".auth-erro");
        if (aviso) aviso.textContent = "O link do e-mail não abriu a sua conta (pode ter vencido ou já ter sido usado). Peça outro em \"Esqueci a senha\" e toque só no e-mail mais novo.";
        mostrarNoTopo(authSecao);
      }
    }
  }
  await atualizarStatus();

  return card;
}

function criarSecaoGemini(db) {
  const card = document.createElement("section");
  card.className = "exercise-card";
  card.innerHTML = `
    <div class="exercise-head"><div class="exercise-name">Chave de IA (Gemini)</div></div>
    <form class="sets gemini-form" style="padding:0 18px 18px;">
      <div class="set-field" style="grid-column:1/-1;">
        <label>Chave de API — sincroniza pela sua conta (se estiver logado em Config), sobrevive a reinstalar o app<input name="chave" type="password" autocomplete="off" /></label>
      </div>
      <div class="set-field" style="grid-column:1/-1;">
        <label>Modelo — troque se a cota grátis do padrão acabar (veja em ai.google.dev/gemini-api/docs/models)<input name="modelo" type="text" placeholder="gemini-3.5-flash-lite" /></label>
      </div>
      <button type="submit" class="swap-pill" style="grid-column:1/-1;">Salvar</button>
      <div class="prev-hint gemini-status" style="grid-column:1/-1;"></div>
    </form>
  `;
  const form = card.querySelector(".gemini-form");
  form.chave.value = getApiKey();
  form.modelo.value = getModelo();
  const status = card.querySelector(".gemini-status");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    await salvarGeminiApiKey(db, form.chave.value.trim());
    await salvarGeminiModelo(db, form.modelo.value.trim());
    status.textContent = "Salvo.";
  });
  return card;
}

const TEXTO_STATUS_PERMISSAO = {
  granted: "Ativado.",
  denied: "Bloqueado — reative nas permissões do navegador/site pra receber lembretes.",
  default: "Ainda não ativado.",
  indisponivel: "Notificações não são suportadas neste navegador.",
};

async function criarSecaoLembretes(db) {
  const card = document.createElement("section");
  card.className = "exercise-card";
  card.innerHTML = `
    <div class="exercise-head"><div class="exercise-name">Lembretes</div></div>
    <div class="sets" style="padding:0 18px 18px; display:flex; flex-direction:column; gap:10px;">
      <div class="prev-hint">Creatina do dia, foto/medida a cada 2 semanas e reavaliação de fase — só chegam enquanto o app estiver aberto (ou for reaberto), sem servidor de push não dá pra garantir aviso com o app fechado.</div>
      <button type="button" class="swap-pill ativar-lembretes-btn"></button>
      <div class="prev-hint lembretes-status"></div>
      <div class="lembrete-treino">
        <label class="lembrete-treino-ativo"><input type="checkbox" class="lt-ativo" /> Lembrete de treino</label>
        <div class="set-field"><label>Horário<input type="time" class="lt-horario" /></label></div>
        <div class="lt-dias" role="group" aria-label="Dias do lembrete"></div>
        <div class="prev-hint lt-status" style="padding:0;"></div>
      </div>
    </div>
  `;

  // Lembrete de treino (horário + dias). Guardado em config — fica só neste
  // aparelho, igual ao dia do ciclo.
  const registro = await get(db, "config", "lembreteTreino");
  const lembrete = { ...LEMBRETE_TREINO_PADRAO, ...(registro?.valor ?? {}) };
  const ativoEl = card.querySelector(".lt-ativo");
  const horarioEl = card.querySelector(".lt-horario");
  const diasEl = card.querySelector(".lt-dias");
  const statusTreino = card.querySelector(".lt-status");
  ativoEl.checked = lembrete.ativo;
  horarioEl.value = lembrete.horario;
  const NOMES_DIAS = ["D", "S", "T", "Q", "Q", "S", "S"];
  const NOMES_DIAS_LONGOS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const salvarLembrete = async () => {
    await put(db, "config", { chave: "lembreteTreino", valor: lembrete });
    statusTreino.textContent = lembrete.ativo
      ? `Às ${lembrete.horario}, se ainda não tiver treinado. Só chega com o app aberto ou quando você abrir.`
      : "Desligado.";
  };
  for (let dia = 0; dia < 7; dia++) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "lt-dia";
    botao.textContent = NOMES_DIAS[dia];
    botao.setAttribute("aria-label", NOMES_DIAS_LONGOS[dia]);
    const desenhar = () => {
      const marcado = lembrete.dias.includes(dia);
      botao.classList.toggle("ativo", marcado);
      botao.setAttribute("aria-pressed", String(marcado));
    };
    desenhar();
    botao.addEventListener("click", async () => {
      lembrete.dias = lembrete.dias.includes(dia) ? lembrete.dias.filter((d) => d !== dia) : [...lembrete.dias, dia].sort();
      desenhar();
      await salvarLembrete();
    });
    diasEl.appendChild(botao);
  }
  ativoEl.addEventListener("change", async () => {
    lembrete.ativo = ativoEl.checked;
    if (lembrete.ativo && statusPermissao() === "default") await pedirPermissaoNotificacao();
    await salvarLembrete();
    atualizar();
  });
  horarioEl.addEventListener("change", async () => {
    if (!horarioEl.value) return;
    lembrete.horario = horarioEl.value;
    await salvarLembrete();
  });
  statusTreino.textContent = lembrete.ativo ? `Às ${lembrete.horario}, se ainda não tiver treinado.` : "Desligado.";
  const botao = card.querySelector(".ativar-lembretes-btn");
  const status = card.querySelector(".lembretes-status");

  const atualizar = () => {
    const permissao = statusPermissao();
    status.textContent = TEXTO_STATUS_PERMISSAO[permissao] ?? "";
    botao.disabled = permissao === "granted" || permissao === "denied" || permissao === "indisponivel";
    botao.textContent = permissao === "granted" ? "Ativado" : "Ativar lembretes";
  };
  atualizar();

  botao.addEventListener("click", async () => {
    await pedirPermissaoNotificacao();
    atualizar();
  });

  return card;
}

function obterDataLocal() {
  const agora = new Date();
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
}

async function criarSecaoSugestoes(db) {
  const hoje = obterDataLocal();
  const perfil = await get(db, "perfil", "1.0");
  const medidas = await getMedidas(db);

  const card = document.createElement("section");
  card.className = "exercise-card";
  card.innerHTML = `<div class="exercise-head"><div class="exercise-name">Sugestões</div></div>`;

  const corpo = document.createElement("div");
  corpo.className = "sets";
  corpo.style.cssText = "padding:0 18px 18px; display:flex; flex-direction:column; gap:14px;";
  card.appendChild(corpo);

  // --- Lembretes ---
  const ultimaMedida = medidas.length > 0 ? [...medidas].sort((a, b) => b.data.localeCompare(a.data))[0].data : undefined;
  if (deveLembrarFotosMedidas(ultimaMedida, hoje)) {
    const aviso = document.createElement("div");
    aviso.className = "prev-hint";
    aviso.textContent = "📸 Já faz 2 semanas (ou mais) desde a última foto/medida de cintura — vale registrar em Evolução. Tendência de semanas conta mais que um número isolado.";
    corpo.appendChild(aviso);
  }

  // --- Reavaliação de fase ---
  if (perfil?.fase) {
    const dataInicioFase = perfil.fase.historico?.at(-1)?.data ?? perfil.dataAtualizacao;
    const dataReavaliacaoAtual = perfil.fase.dataReavaliacao ?? calcularDataReavaliacaoSugerida(dataInicioFase);

    if (devePedirReavaliacaoFase(dataReavaliacaoAtual, hoje)) {
      const aviso = document.createElement("div");
      aviso.className = "prev-hint";
      aviso.textContent = `🔁 Hora de reavaliar a fase "${perfil.fase.atual}" — confira a tendência de bioimpedância e fotos das últimas semanas antes de decidir manter, ajustar volume ou trocar de fase.`;
      corpo.appendChild(aviso);
    }

    const reavaliacaoForm = document.createElement("form");
    reavaliacaoForm.className = "sets";
    reavaliacaoForm.style.cssText = "display:contents;";
    reavaliacaoForm.innerHTML = `
      <div class="set-field" style="grid-column:1/-1;">
        <label>Data de reavaliação da fase "${perfil.fase.atual}" (sugestão: 6-8 semanas do início)<input name="dataReavaliacao" type="date" /></label>
      </div>
      <button type="submit" class="swap-pill" style="grid-column:1/-1;">Salvar data</button>
      <div class="prev-hint reavaliacao-status" style="grid-column:1/-1;"></div>
    `;
    reavaliacaoForm.querySelector('input[name="dataReavaliacao"]').value = dataReavaliacaoAtual;
    const status = reavaliacaoForm.querySelector(".reavaliacao-status");
    reavaliacaoForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const novaData = reavaliacaoForm.dataReavaliacao.value;
      const perfilAtualizado = { ...perfil, fase: { ...perfil.fase, dataReavaliacao: novaData } };
      await put(db, "perfil", perfilAtualizado);
      status.textContent = "Salvo.";
    });
    corpo.appendChild(reavaliacaoForm);
  }

  // --- Conteúdo informativo (estático, só leitura) ---
  corpo.appendChild(criarBlocoInformativo("Curiosidades contra-intuitivas", [
    "Treinar um músculo 3x/semana não é \"melhor\" que 1x, se o volume total for igual — frequência distribui o mesmo volume com mais qualidade, não é estímulo extra por si só.",
    "Pegar pesado não é necessário: 10-15 repetições bem executadas rendem o mesmo que 5 repetições pesadas, contanto que o esforço seja real.",
    "Máquina não é \"menos eficiente\" que peso livre — não há diferença de hipertrofia detectada entre as duas.",
    "Abdômen treinado todo dia não \"define a barriga\" mais rápido — um estudo de 6 semanas, 5x/semana, 7 exercícios de abdômen, não mudou nem a gordura abdominal nem a circunferência.",
    "Chegar exatamente na falha não é comprovadamente melhor que \"quase falha\" — falha total custa mais recuperação sem entregar mais resultado proporcional.",
  ]));

  corpo.appendChild(criarBlocoInformativo("Por que o app decide assim", [
    "Déficit moderado, não agressivo: acelera perda de peso (água + músculo + gordura juntos), não de gordura especificamente — e dieta muito restritiva costuma durar semanas, não meses.",
    "Peito em volume intermediário durante a fase de definição: déficit calórico limita quanto o corpo constrói músculo ao mesmo tempo — o volume reflete essa realidade.",
    "Bíceps virou prioridade 2 porque foi declarado como objetivo real — antes disso recebia só estímulo indireto, suficiente pra manutenção, não pra crescimento visível.",
    "A IA só interpreta, nunca decide volume, progressão, deload ou meta calórica — decisão de treino precisa ser auditável e reproduzível, mesma situação sempre gera a mesma resposta.",
    "PWA em vez de app nativo: o único ganho real de nativo seria notificação na tela bloqueada, que não faz falta aqui — PWA entrega o resto (offline, ícone, tela cheia) sem o custo de Mac + Xcode + conta Apple.",
    "Abdômen nunca vira dia isolado: perda de gordura localizada não existe — é o resultado mais replicado dessa área da ciência do exercício.",
  ]));

  corpo.appendChild(criarBlocoInformativo("Expectativa de tempo realista", [
    "Mudanças visíveis (foto, roupa) costumam levar 8-12 semanas, mesmo com tudo certo — antes disso o progresso é majoritariamente invisível.",
    "Força sobe mais rápido que estética no início — é adaptação neural, o sistema nervoso ficando mais eficiente antes do crescimento muscular de fato.",
    "Bioimpedância oscila por água — só a tendência de 3-4 semanas conta, não uma leitura isolada.",
    "Dado o histórico de pouca consistência, manter a rotina por 4 semanas seguidas já é um resultado mensurável, antes mesmo de qualquer mudança física aparecer.",
  ]));

  return card;
}

function criarBlocoInformativo(titulo, itens) {
  const bloco = document.createElement("details");
  bloco.style.cssText = "border-top:1px solid var(--line); padding-top:12px;";
  const resumo = document.createElement("summary");
  resumo.style.cssText = "cursor:pointer; font-weight:600;";
  resumo.textContent = titulo;
  bloco.appendChild(resumo);
  const lista = document.createElement("ul");
  lista.style.cssText = "margin:10px 0 0; padding-left:18px; display:flex; flex-direction:column; gap:8px;";
  for (const item of itens) {
    const li = document.createElement("li");
    li.className = "prev-hint";
    li.textContent = item;
    lista.appendChild(li);
  }
  bloco.appendChild(lista);
  return bloco;
}

function dataDeHoje() {
  const agora = new Date();
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
}

// Idade, altura e sexo só eram preenchidos na semeadura inicial (data/perfil.json)
// ou (idade) uma vez, no formulário travado da Dieta — sem nenhum lugar pra
// corrigir depois se algo entrou errado. Como os três alimentam o cálculo de
// TMB (Mifflin-St Jeor, js/engine/nutricao.js), um erro aqui fica preso pra
// sempre até editar o backup JSON na mão. Peso já é editável em Evolução
// (é medida que muda com frequência) — não duplicado aqui de propósito.
async function criarSecaoPerfil(db) {
  const perfil = await get(db, "perfil", "1.0");
  const dadosBasicos = perfil?.dadosBasicos ?? {};

  const card = document.createElement("section");
  card.className = "exercise-card";
  card.innerHTML = `<div class="exercise-head"><div class="exercise-name">Dados do perfil</div></div>`;

  const form = document.createElement("form");
  form.className = "sets";
  form.style.padding = "0 18px 18px";
  form.innerHTML = `
    <div class="set-field">
      <label>Idade<input name="idade" type="number" min="10" max="100" /></label>
    </div>
    <div class="set-field">
      <label>Altura (cm)<input name="altura_cm" type="number" min="100" max="250" /></label>
    </div>
    <div class="set-field" style="grid-column:1/-1;">
      <label>Sexo (usado na fórmula de TMB — Mifflin-St Jeor)
        <select name="sexo">
          <option value="masculino">Masculino</option>
          <option value="feminino">Feminino</option>
        </select>
      </label>
    </div>
    <button type="submit" class="swap-pill" style="grid-column:1/-1;">Salvar</button>
    <div class="prev-hint perfil-status" style="grid-column:1/-1;"></div>
  `;
  if (dadosBasicos.idade != null) form.idade.value = dadosBasicos.idade;
  if (dadosBasicos.altura_cm != null) form.altura_cm.value = dadosBasicos.altura_cm;
  form.sexo.value = dadosBasicos.sexo ?? "masculino";
  card.appendChild(form);

  const status = form.querySelector(".perfil-status");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const idade = Number(form.idade.value) || undefined;
    const altura_cm = Number(form.altura_cm.value) || undefined;
    const sexo = form.sexo.value;
    const perfilAtual = (await get(db, "perfil", "1.0")) ?? perfil;
    const perfilAtualizado = {
      ...perfilAtual,
      dadosBasicos: { ...perfilAtual?.dadosBasicos, idade, altura_cm, sexo },
    };
    await put(db, "perfil", perfilAtualizado);
    status.textContent = "Salvo.";
  });

  return card;
}

async function criarSecaoEquipamento(db) {
  const equipamento = await getEquipamento(db);

  const card = document.createElement("section");
  card.className = "exercise-card";
  card.innerHTML = `<div class="exercise-head"><div class="exercise-name">Equipamento (barra e anilhas)</div></div>`;

  const form = document.createElement("form");
  form.className = "sets";
  form.style.padding = "0 18px 18px";
  form.innerHTML = `
    <div class="set-field" style="grid-column:1/-1;">
      <label>Peso da barra (kg)<input name="pesoBarra" type="number" step="0.5" /></label>
    </div>
    <div class="set-field" style="grid-column:1/-1;">
      <label>Anilhas disponíveis (kg, separadas por vírgula)<input name="anilhas" type="text" /></label>
    </div>
    <button type="submit" class="swap-pill" style="grid-column:1/-1;">Salvar</button>
    <div class="prev-hint equipamento-status" style="grid-column:1/-1;"></div>
  `;
  form.pesoBarra.value = equipamento.pesoBarra;
  form.anilhas.value = equipamento.anilhasDisponiveis.join(", ");
  card.appendChild(form);

  const status = form.querySelector(".equipamento-status");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const pesoBarra = Number(form.pesoBarra.value);
    const anilhasDisponiveis = form.anilhas.value
      .split(",")
      .map((v) => Number(v.trim()))
      .filter((v) => Number.isFinite(v) && v > 0);
    if (!(pesoBarra > 0) || anilhasDisponiveis.length === 0) {
      status.textContent = "Preencha o peso da barra e ao menos uma anilha válida.";
      return;
    }
    await salvarEquipamento(db, { pesoBarra, anilhasDisponiveis });
    status.textContent = "Salvo.";
  });

  return card;
}

// Rola até o elemento (a parte de login fica no fim da Config) e, se vier,
// põe o cursor no campo.
// Espera a tela entrar no documento e a transição acabar antes de rolar.
function mostrarNoTopo(elemento, campo = null) {
  let tentativas = 0;
  const tentar = () => {
    if (!elemento.isConnected && tentativas++ < 60) {
      setTimeout(tentar, 50);
      return;
    }
    setTimeout(() => {
      elemento.scrollIntoView({ block: "center" });
      campo?.focus({ preventScroll: true });
    }, 400);
  };
  tentar();
}
