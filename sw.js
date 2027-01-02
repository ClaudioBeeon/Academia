// sw.js
const CACHE_NAME = "app-treino-shell-v107";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/tokens.css",
  "./css/styles.css",
  "./js/app.js",
  "./js/data/db.js",
  "./js/data/seed.js",
  "./js/data/historico.js",
  "./js/data/exportImport.js",
  "./js/data/checkin.js",
  "./js/data/cardio.js",
  "./js/engine/progressao.js",
  "./js/engine/pesoSemana.js",
  "./js/screens/cardPeso.js",
  "./js/engine/volume.js",
  "./js/engine/rir.js",
  "./js/engine/recuperacaoMuscular.js",
  "./js/engine/substituicao.js",
  "./js/engine/anilhas.js",
  "./js/engine/aquecimento.js",
  "./js/engine/recordes.js",
  "./js/engine/medidas.js",
  "./js/engine/sessao.js",
  "./js/engine/graficos.js",
  "./js/engine/sequenciaSemanal.js",
  "./js/engine/alertasRecuperacao.js",
  "./js/engine/alertasDesempenho.js",
  "./js/engine/alertasVolume.js",
  "./js/engine/cardio.js",
  "./js/engine/sessaoGerada.js",
  "./js/engine/contextoSessao.js",
  "./js/engine/fichaFixa.js",
  "./js/engine/atividade.js",
  "./js/engine/cobertura.js",
  "./js/engine/consistencia.js",
  "./js/engine/readiness.js",
  "./js/engine/estadoTreino.js",
  "./js/engine/resumoSemana.js",
  "./js/data/equipamento.js",
  "./js/data/medidas.js",
  "./js/data/sequenciaSemanal.js",
  "./js/data/dieta.js",
  "./js/engine/nutricao.js",
  "./js/ai/gemini.js",
  "./js/data/habitos.js",
  "./js/data/observacoesTreino.js",
  "./js/data/sync.js",
  "./js/data/syncStatus.js",
  "./js/data/supabaseClient.js",
  "./js/data/ficha.js",
  "./js/data/postura.js",
  "./js/data/perguntasIA.js",
  "./js/data/notasExercicio.js",
  "./js/data/chavesApi.js",
  "./js/engine/autorregulacao.js",
  "./js/engine/lembretes.js",
  "./js/engine/perguntasDiarias.js",
  "./js/lib/notificacoes.js",
  "./js/screens/treino.js",
  "./js/screens/timer.js",
  "./js/screens/biblioteca.js",
  "./js/screens/historico.js",
  "./js/screens/config.js",
  "./js/screens/perguntasDiarias.js",
  "./js/screens/evolucao.js",
  "./js/screens/divisao.js",
  "./js/screens/execucao.js",
  "./js/screens/fila.js",
  "./js/screens/relatorio.js",
  "./js/screens/sessao.js",
  "./js/screens/seletorCarga.js",
  "./js/screens/iconeExercicio.js",
  "./js/screens/transicaoTela.js",
  "./js/screens/dieta.js",
  "./js/screens/postura.js",
  "./js/screens/cardioTimer.js",
  "./js/lib/timerFlutuante.js",
  "./js/screens/widgetFlutuante.js",
  "./js/screens/caixaPerguntaIA.js",
  "./js/screens/novaAtividade.js",
  "./js/screens/telaSerieCheia.js",
  "./js/screens/editorCadencia.js",
  "./js/engine/cadencia.js",
  "./js/engine/ondaCadencia.js",
  "./js/data/ajustesCadencia.js",
  "./js/data/ajustesSessao.js",
  "./js/screens/substituirExercicio.js",
  "./js/screens/confirmarAcao.js",
  "./js/screens/folhasExercicio.js",
  "./js/screens/cardsAcompanhamento.js",
  "./js/engine/personal.js",
  "./js/engine/adaptacao.js",
  "./js/data/adaptacoes.js",
  "./js/data/exerciciosNoah.js",
  "./js/data/imagensNoah.js",
  "./js/engine/exercicioNoah.js",
  "./js/data/recadosPersonal.js",
  "./js/screens/resultadoSerie.js",
  "./js/screens/volei.js",
  "./js/data/volei.js",
  "./js/data/programaVolei.js",
  "./js/engine/volei.js",
  "./js/data/testesSalto.js",
  "./js/data/guiaToqueVolei.js",
  "./js/data/guiaAtaqueVolei.js",
  "./js/screens/historicoSessoes.js",
  "./js/engine/calorias.js",
  "./js/data/cardioEmAndamento.js",
  "./js/data/imagensExercicio.js",
  "./js/screens/cardioPrompt.js",
  "./js/screens/indicadorSync.js",
  "./js/lib/spring.js",
  "./js/lib/detailsAnimado.js",
  "./js/lib/autoResizeTextarea.js",
  "./js/lib/tema.js",
  "./js/lib/relogioSessao.js",
  "./js/lib/graficoLinha.js",
  "./js/data/iconesExercicio.js",
  "./data/perfil.json",
  "./data/protocolo.json",
  "./data/exercicios.json",
  "./data/dieta.json",
  "./data/ficha.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: "reload" }))))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    // no-cache: o GitHub Pages manda guardar 10 min, e isso segurava a versão velha.
    fetch(event.request, { cache: "no-cache" })
      .then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => cached || Response.error())
      )
  );
});
