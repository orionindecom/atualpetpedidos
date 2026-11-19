import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { criarLimiteGeral, usuarioDoToken } from "../src/middlewares/rateLimitMiddleware.js";

process.env.JWT_SECRET ||= "segredo-de-teste-com-mais-de-32-caracteres!!";

let prefixos = 0;
async function servidor(t, limites) {
  const app = express();
  app.use(criarLimiteGeral({ ...limites, prefixo: `teste-${++prefixos}` }));
  app.get("/x", (req, res) => res.json({ ok: true }));
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return async (token) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/x`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    return { status: r.status, retryAfter: r.headers.get("retry-after") };
  };
}
const token = (id) => jwt.sign({ id, tipo: "logistica", tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
const sequencia = async (chamar, n, t) => { const r = []; for (let i = 0; i < n; i += 1) r.push((await chamar(t)).status); return r; };

test("visitante continua limitado por IP e recebe Retry-After", async (t) => {
  const chamar = await servidor(t, { maxAnonimo: 5, maxUsuario: 50, maxIp: 100 });
  const status = await sequencia(chamar, 6);
  assert.deepEqual(status, [200, 200, 200, 200, 200, 429]);
  const bloqueado = await chamar();
  assert.equal(bloqueado.status, 429);
  assert.ok(Number(bloqueado.retryAfter) > 0);
});

test("usuários do mesmo IP têm limites próprios e não bloqueiam visitantes nem colegas", async (t) => {
  const chamar = await servidor(t, { maxAnonimo: 5, maxUsuario: 8, maxIp: 100 });
  const ana = token("a".repeat(24));
  const bia = token("b".repeat(24));
  assert.deepEqual(await sequencia(chamar, 8, ana), Array(8).fill(200));
  assert.equal((await chamar(ana)).status, 429, "Ana excedeu o próprio limite");
  assert.deepEqual(await sequencia(chamar, 8, bia), Array(8).fill(200), "Bia não é afetada");
  assert.equal((await chamar()).status, 200, "visitante usa outro limite");
});

test("token forjado, expirado ou malformado conta como visitante", async (t) => {
  const chamar = await servidor(t, { maxAnonimo: 3, maxUsuario: 50, maxIp: 100 });
  const forjado = jwt.sign({ id: "c".repeat(24) }, "outro-segredo-qualquer-com-mais-de-32-caracteres");
  const expirado = jwt.sign({ id: "d".repeat(24), exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET);
  assert.equal(usuarioDoToken({ headers: { authorization: `Bearer ${forjado}` } }), null);
  assert.equal(usuarioDoToken({ headers: { authorization: `Bearer ${expirado}` } }), null);
  assert.equal(usuarioDoToken({ headers: { authorization: "Bearer abc" } }), null);
  assert.deepEqual([(await chamar(forjado)).status, (await chamar(expirado)).status, (await chamar("abc")).status, (await chamar()).status], [200, 200, 200, 429]);
});

test("teto por IP contém inundação mesmo com muitos tokens válidos", async (t) => {
  const chamar = await servidor(t, { maxAnonimo: 5, maxUsuario: 5, maxIp: 12 });
  const status = [];
  for (let i = 0; i < 15; i += 1) status.push((await chamar(token(String(i).padStart(24, "0")))).status);
  assert.deepEqual(status.slice(0, 12), Array(12).fill(200));
  assert.deepEqual(status.slice(12), [429, 429, 429]);
});
