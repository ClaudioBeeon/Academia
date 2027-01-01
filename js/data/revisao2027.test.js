// O celular com a ficha de 5 dias recebe a semana nova sem perder nada.
import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { openDatabase, get, getAll, put } from "./db.js";
import { trazerRevisoesDoRepositorio } from "./seed.js";
import { getInicioDoBloco } from "./ficha.js";

const ler = async (url) => ({ json: async () => JSON.parse(readFileSync(new URL(`../../${url}`, import.meta.url), "utf8")) });

test("troca ficha e protocolo, marca o começo do bloco e mantém histórico e perfil", async () => {
  const db = await openDatabase();
  const nova = await (await ler("data/ficha.json")).json();
  const protocolo = await (await ler("data/protocolo.json")).json();
  await put(db, "ficha", { versao: "1.0", revisao: "2026-10-17b", nome: "Bloco 1 — Peito, bíceps e postura (revisão 24/09)", dias: [] });
  const { revisao, ...protocoloVelho } = protocolo;
  await put(db, "protocolo", { ...protocoloVelho, notaDaRevisao20270101: undefined });
  await put(db, "perfil", { versao: "1.0", diasVolei: [0, 1, 4], dadosBasicos: { peso_kg: 72 } });
  await put(db, "config", { chave: "inicioDoBloco", valor: "2026-11-20" });
  await put(db, "historicoSeries", { data: "2026-12-27", exercicioId: "supino_reto_maquina", carga: 30, reps: 10 });

  const alterados = await trazerRevisoesDoRepositorio(db, ler);
  assert.ok(alterados.includes("ficha") && alterados.includes("protocolo"));
  assert.equal((await get(db, "ficha", "1.0")).revisao, nova.revisao);
  assert.equal((await getAll(db, "protocolo"))[0].revisao, revisao);
  assert.equal(await getInicioDoBloco(db), "2027-01-05");
  assert.equal((await getAll(db, "historicoSeries")).length, 1);
  assert.equal((await get(db, "perfil", "1.0")).dadosBasicos.peso_kg, 72);

  // Na segunda vez não mexe: nem no bloco que a pessoa recomeçou.
  await put(db, "config", { chave: "inicioDoBloco", valor: "2027-01-12" });
  assert.deepEqual(await trazerRevisoesDoRepositorio(db, ler), []);
  assert.equal(await getInicioDoBloco(db), "2027-01-12");
});
