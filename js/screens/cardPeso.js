// js/screens/cardPeso.js
//
// Card da Início pra anotar o peso da manhã (e a cintura, uma vez por
// semana) sem ir até a Evolução. Mostra a média de 7 dias, não o peso do dia.
import { getMedidas, registrarMedida } from "../data/medidas.js";
import { resumirPeso, marcoDeHoje } from "../engine/pesoSemana.js";

const numero = (v) => String(v).replace(".", ",");

function lerNumero(campo, min, max) {
  const texto = campo?.value.trim().replace(",", ".") ?? "";
  if (texto === "") return { vazio: true };
  const valor = Number(texto);
  return valor >= min && valor <= max ? { valor } : { erro: true };
}

export async function montarCardPeso(db, hoje, ficha) {
  const resumo = resumirPeso(await getMedidas(db), hoje);
  const marco = marcoDeHoje(ficha?.marcos, hoje);

  const card = document.createElement("section");
  card.className = "exercise-card card-peso";
  card.innerHTML = `
    <div class="exercise-head">
      <div><div class="exercise-name">Peso da semana</div><div class="exercise-meta"></div></div>
      <div class="pausa-contador">${resumo.manhas}/4</div>
    </div>
    <div style="padding:0 18px 18px; display:grid; gap:10px;">
      <p class="prev-hint card-peso-texto" style="padding:0;"></p>
      <form style="display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">
        ${resumo.pesoDeHoje == null ? `<div class="set-field" style="flex:1 1 110px;"><label>Peso (kg)<input name="peso" type="text" inputmode="decimal" autocomplete="off" /></label></div>` : ""}
        ${resumo.pedirCintura ? `<div class="set-field" style="flex:1 1 110px;"><label>Cintura (cm)<input name="cintura" type="text" inputmode="decimal" autocomplete="off" /></label></div>` : ""}
        <button type="submit" class="swap-pill">Salvar</button>
      </form>
      <p class="prev-hint card-peso-status" role="status" style="padding:0;"></p>
    </div>`;

  card.querySelector(".exercise-meta").textContent = resumo.media == null
    ? "Pese em jejum, 4 manhãs ou mais por semana"
    : `Média de 7 dias: ${numero(resumo.media)} kg`;
  const partes = [];
  if (marco) partes.push(marco.texto);
  if (resumo.diferenca != null) {
    partes.push(resumo.diferenca === 0
      ? "A média está igual à da semana passada."
      : `A média ${resumo.diferenca < 0 ? "caiu" : "subiu"} ${numero(Math.abs(resumo.diferenca))} kg em uma semana.`);
  }
  if (resumo.pedirCintura) partes.push("Cintura: uma vez por semana, na altura do umbigo, com o ar solto.");
  const texto = card.querySelector(".card-peso-texto");
  texto.textContent = partes.join(" ");
  texto.hidden = partes.length === 0;

  const form = card.querySelector("form");
  if (!form.peso && !form.cintura) form.hidden = true;
  const status = card.querySelector(".card-peso-status");
  if (resumo.pesoDeHoje != null) status.textContent = `Hoje: ${numero(resumo.pesoDeHoje)} kg, anotado.`;

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const peso = lerNumero(form.peso, 40, 200);
    const cintura = lerNumero(form.cintura, 50, 160);
    if (peso.erro || cintura.erro) { status.textContent = "Confira o número: peso em kg e cintura em cm."; return; }
    if (peso.vazio && cintura.vazio) { status.textContent = "Escreva o peso ou a cintura."; return; }
    form.querySelector("button").disabled = true;
    await registrarMedida(db, { data: hoje, peso_kg: peso.valor, cintura_cm: cintura.valor });
    card.replaceWith(await montarCardPeso(db, hoje, ficha));
  });
  return card;
}
