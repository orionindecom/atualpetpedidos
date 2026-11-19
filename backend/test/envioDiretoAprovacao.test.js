// Envio direto ("Marcar como enviado") exige pedido aprovado. Banco em memória.
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import Pedido from "../src/models/Pedido.js";
import Usuario from "../src/models/Usuario.js";
import NatalConta from "../src/models/NatalConta.js";
import NatalLote from "../src/models/NatalLote.js";
import NatalAuditoria from "../src/models/NatalAuditoria.js";
import NatalMovimentoCupom from "../src/models/NatalMovimentoCupom.js";
import { NatalCampanhaEstado } from "../src/models/NatalCampanhaEstado.js";
import pedidoRouter from "../src/routes/pedidoRoutes.js";
import { resetIndicesNatalParaTestes } from "../src/services/natalBaseService.js";

process.env.JWT_SECRET ||= "segredo-de-teste-com-mais-de-32-caracteres!!";

let replSet;
let server;
let base;
let seq = 0;

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: "envio-direto" });
  const app = express();
  app.use(express.json());
  app.use("/api/pedidos", pedidoRouter);
  await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  server?.close();
  await mongoose.disconnect();
  await replSet?.stop();
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  resetIndicesNatalParaTestes();
  await Pedido.syncIndexes();
  await NatalCampanhaEstado.create({ _id: "natal-2026", modoCumulativo: "ativo" });
});

const usuario = (tipo) => {
  seq += 1;
  return Usuario.create({
    nomeResponsavel: `${tipo} ${seq}`,
    nomeFantasia: tipo === "cliente" ? `Distribuidora ${seq}` : undefined,
    razaoSocial: tipo === "cliente" ? `Distribuidora ${seq} LTDA` : undefined,
    email: `${tipo}${seq}@envio.local`, senha: "hash", tipo, statusCadastro: "aprovado",
  });
};

const chamar = async (pessoa, metodo, caminho, corpo) => {
  const token = jwt.sign({ id: String(pessoa._id), tipo: pessoa.tipo, tokenVersion: 0 }, process.env.JWT_SECRET);
  const r = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
  });
  return { status: r.status, body: await r.json() };
};

const pedido = async (cliente, status, valor = 12000, extra = {}) => {
  seq += 1;
  return Pedido.create({
    numeroPedido: `ENV-${seq}`, clienteId: cliente._id, nomeFantasiaCliente: cliente.nomeFantasia,
    tabelaPrecoId: new mongoose.Types.ObjectId(), dia: 19, mes: 11, ano: 2026,
    itens: [{ produtoId: new mongoose.Types.ObjectId(), nomeProduto: "Shampoo", quantidade: 1, quantidadeSeparada: 0, valorUnitario: valor, subtotal: valor }],
    valorTotal: valor, status, ...extra,
  });
};

const fotoCampanha = async (clienteId) => ({
  conta: JSON.stringify((await NatalConta.findOne({ clienteId }).lean())?.acumulado || null),
  lotes: await NatalLote.countDocuments({ clienteId }),
  movimentos: await NatalMovimentoCupom.countDocuments({}),
  auditorias: await NatalAuditoria.countDocuments({}),
});

test("pedido aguardando aprovação: envio direto recusado com mensagem clara, sem gravação e sem cupons", async () => {
  const admin = await usuario("admin");
  const cliente = await usuario("cliente");
  const alvo = await pedido(cliente, "aguardando_aprovacao", 30000);
  const antes = await Pedido.findById(alvo._id).select("+historicoStatus").lean();
  const campanhaAntes = await fotoCampanha(cliente._id);
  const r = await chamar(admin, "PATCH", `/pedidos/${alvo._id}/marcar-enviado`);
  assert.equal(r.status, 409);
  assert.match(r.body.message, /Aprove o pedido antes de marcá-lo como enviado/);
  const depois = await Pedido.findById(alvo._id).select("+historicoStatus").lean();
  assert.equal(depois.status, "aguardando_aprovacao");
  assert.equal(depois.__v, antes.__v);
  assert.equal(depois.aprovacao, undefined, "não aprova automaticamente");
  assert.equal(depois.dataEnvio, undefined);
  assert.deepEqual(depois.historicoStatus, antes.historicoStatus);
  assert.deepEqual(await fotoCampanha(cliente._id), campanhaAntes);
});

test("permissões: somente Admin usa o envio direto, aprovado ou não", async () => {
  const cliente = await usuario("cliente");
  for (const status of ["aguardando_aprovacao", "aprovado"]) {
    const alvo = await pedido(cliente, status);
    for (const tipo of ["comercial", "vendedor", "logistica", "marketing", "groomer", "cliente"]) {
      assert.equal((await chamar(await usuario(tipo), "PATCH", `/pedidos/${alvo._id}/marcar-enviado`)).status, 403, `${tipo} ${status}`);
    }
    assert.equal((await Pedido.findById(alvo._id).lean()).status, status);
  }
});

test("aprovação libera cupons uma única vez; envio direto depois não duplica nada", async () => {
  const admin = await usuario("admin");
  const cliente = await usuario("cliente");
  const alvo = await pedido(cliente, "aguardando_aprovacao", 20000);
  assert.equal((await chamar(admin, "PATCH", `/pedidos/${alvo._id}/aprovar`)).status, 200);
  const aposAprovacao = await fotoCampanha(cliente._id);
  assert.equal(JSON.parse(aposAprovacao.conta).cuponsDevidos, 200);
  assert.ok(aposAprovacao.movimentos > 0, "aprovação registra o movimento de cupons");
  for (let i = 0; i < 3; i += 1) {
    assert.equal((await chamar(admin, "PATCH", `/pedidos/${alvo._id}/marcar-enviado`)).status, 200);
  }
  assert.deepEqual(await fotoCampanha(cliente._id), aposAprovacao, "envio (e repetições) não mexe na campanha");
  const persistido = await Pedido.findById(alvo._id).select("+historicoStatus").lean();
  assert.deepEqual(persistido.historicoStatus.map((h) => h.novoStatus), ["aprovado", "enviado"]);
});

test("aprovação e envio direto simultâneos: uma aprovação, cupons uma vez, envio só após aprovar", async () => {
  const admin = await usuario("admin");
  for (let rodada = 0; rodada < 8; rodada += 1) {
    const cliente = await usuario("cliente");
    const alvo = await pedido(cliente, "aguardando_aprovacao", 12000);
    const [aprovacao, envio] = await Promise.all([
      chamar(admin, "PATCH", `/pedidos/${alvo._id}/aprovar`),
      chamar(admin, "PATCH", `/pedidos/${alvo._id}/marcar-enviado`),
    ]);
    assert.equal(aprovacao.status, 200);
    assert.ok([200, 409].includes(envio.status));
    const final = await Pedido.findById(alvo._id).select("+historicoStatus").lean();
    assert.ok(final.aprovacao?.aprovadoEm, "aprovação sempre registrada");
    assert.equal(final.historicoStatus.filter((h) => h.novoStatus === "aprovado").length, 1);
    assert.equal(final.status, envio.status === 200 ? "enviado" : "aprovado");
    assert.equal((await NatalConta.findOne({ clienteId: cliente._id }).lean()).acumulado.cuponsDevidos, 100);
  }
});

test("regressão: demais avanços administrativos continuam iguais", async () => {
  const admin = await usuario("admin");
  const cliente = await usuario("cliente");
  for (const status of ["aprovado", "novo", "em_analise", "separando", "separado", "faturado"]) {
    const alvo = await pedido(cliente, status, 100);
    const r = await chamar(admin, "PATCH", `/pedidos/${alvo._id}/marcar-enviado`);
    assert.equal(r.status, 200, `${status}: ${r.body.message}`);
    assert.equal(r.body.pedido.status, "enviado");
  }
  for (const status of ["enviado", "entregue", "retirado", "cancelado"]) {
    const extra = status === "retirado" ? { retiradoEm: new Date(), retiradoPor: { usuarioId: admin._id, usuarioTipo: "admin" } } : status === "entregue" ? { dataEntrega: new Date() } : {};
    const alvo = await pedido(cliente, status, 100, extra);
    assert.equal((await chamar(admin, "PATCH", `/pedidos/${alvo._id}/marcar-enviado`)).status, status === "enviado" ? 200 : 409, status);
  }
  // Retirada (faturado legado) e cancelamento seguem disponíveis.
  const faturado = await pedido(cliente, "faturado", 100);
  assert.equal((await chamar(admin, "PATCH", `/pedidos/${faturado._id}/retirar`)).status, 200);
  const aguardandoRetirada = await pedido(cliente, "aguardando_aprovacao", 100);
  assert.equal((await chamar(admin, "PATCH", `/pedidos/${aguardandoRetirada._id}/retirar`)).status, 409);
  assert.equal((await chamar(admin, "PUT", `/pedidos/${aguardandoRetirada._id}/status`, { status: "cancelado" })).status, 200);
  // Aprovação comum continua funcionando e liberando para a Logística.
  const novo = await pedido(cliente, "aguardando_aprovacao", 100);
  assert.equal((await chamar(admin, "PATCH", `/pedidos/${novo._id}/aprovar`)).status, 200);
});
