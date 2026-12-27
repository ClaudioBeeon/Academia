import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { openDatabase, put } from "./db.js";
import { lerWebpBase64, receberImagensNoah } from "./imagensNoah.js";

const WEBP = btoa("RIFF\x04\x00\x00\x00WEBPxx");

// Cliente falso que respeita os filtros, como o PostgREST.
function cliente(tabela) {
  return {
    from: () => {
      const filtros = [];
      const consulta = {
        select: () => consulta,
        eq: (campo, valor) => { filtros.push([campo, valor]); return consulta; },
        then: (ok) => ok({ data: tabela.filter((l) => filtros.every(([c, v]) => l[c] === v)), error: null }),
      };
      return consulta;
    },
  };
}
const linha = (record_key, webpBase64, extra = {}) => ({
  user_id: "u", store_name: "imagensNoah", record_key, deleted: false, updated_at: "2026-12-27T18:00:00.000Z", data: { webpBase64 }, ...extra,
});

test("só aceita WebP de verdade e até 400 KB", () => {
  assert.equal(lerWebpBase64(WEBP).bytes.length, 14);
  assert.equal(lerWebpBase64(`data:image/webp;base64,${WEBP}`).bytes.length, 14);
  assert.match(lerWebpBase64(btoa("<svg onload=x>")).erro, /WebP/);
  assert.match(lerWebpBase64("###").erro, /base64/);
  assert.match(lerWebpBase64("A".repeat(700 * 1024)).erro, /400 KB/);
  assert.ok(lerWebpBase64(undefined).erro);
});

test("sobe a que falta uma vez só; ignora apagada, inválida, de outra conta e de exercício desconhecido", async () => {
  const db = await openDatabase();
  for (const id of ["pogo", "ruim", "fora", "apagada"]) await put(db, "exercicios", { id, nome: id });
  const tabela = [
    linha("pogo", WEBP), linha("ruim", btoa("oi")), linha("nao_existe", WEBP),
    linha("apagada", WEBP, { deleted: true }), linha("fora", WEBP, { user_id: "outro" }),
  ];
  const bucket = [];
  const deps = {
    isConfiguredImpl: () => true, getUsuarioImpl: async () => ({ id: "u" }), getClienteImpl: async () => cliente(tabela),
    listarImpl: async () => bucket.map((nome) => ({ nome })), subirImpl: async (nome, blob) => { assert.equal(blob.type, "image/webp"); bucket.push(nome); },
  };
  assert.deepEqual(await receberImagensNoah(db, deps), ["pogo"]);
  assert.deepEqual(bucket, [`pogo-${Date.parse("2026-12-27T18:00:00Z")}.webp`]);
  assert.deepEqual(await receberImagensNoah(db, deps), [], "não sobe de novo");

  tabela[0].updated_at = "2026-12-28T10:00:00.000Z";
  assert.deepEqual(await receberImagensNoah(db, deps), ["pogo"], "imagem nova entra");
  db.close();
});
