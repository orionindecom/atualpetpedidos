import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import Pedido from "../src/models/Pedido.js";
import Usuario from "../src/models/Usuario.js";
import pedidoRouter from "../src/routes/pedidoRoutes.js";
import logisticaRouter from "../src/routes/logisticaRoutes.js";
import dashboardRouter from "../src/routes/dashboardRoutes.js";
import pedidoMetricasRouter from "../src/routes/pedidoMetricasRoutes.js";

process.env.JWT_SECRET ||= "segredo-de-teste-com-mais-de-32-caracteres!!";

let replSet;
let server;
let base;
let sequencia = 0;

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: "fluxo-entrega" });
  const app = express();
  app.use(express.json());
  app.use("/api/pedidos", pedidoRouter);
  app.use("/api/logistica", logisticaRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/admin/metricas-pedidos", pedidoMetricasRouter);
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
  await Pedido.syncIndexes();
});

const criarUsuario = (tipo, extra = {}) => {
  sequencia += 1;
  return Usuario.create({
    nomeResponsavel: `${tipo} ${sequencia}`,
    nomeFantasia: tipo === "cliente" ? `Distribuidora ${sequencia}` : undefined,
    razaoSocial: tipo === "cliente" ? `Distribuidora ${sequencia} LTDA` : undefined,
    email: `${tipo}${sequencia}@fluxo.local`,
    senha: "hash",
    tipo,
    statusCadastro: "aprovado",
    ...extra,
  });
};

const chamar = async (usuario, metodo, caminho, corpo) => {
  const token = jwt.sign({ id: String(usuario._id), tipo: usuario.tipo, tokenVersion: 0 }, process.env.JWT_SECRET);
  const resposta = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
  });
  const texto = await resposta.text();
  return { status: resposta.status, body: texto ? JSON.parse(texto) : null };
};

const criarPedido = async (cliente, status = "aprovado", extra = {}) => {
  sequencia += 1;
  return Pedido.create({
    numeroPedido: `AP-TESTE-${String(sequencia).padStart(4, "0")}`,
    clienteId: cliente._id,
    vendedorResponsavelId: cliente.vendedorResponsavelId,
    nomeFantasiaCliente: cliente.nomeFantasia,
    tabelaPrecoId: new mongoose.Types.ObjectId(),
    dia: 19, mes: 11, ano: 2026,
    itens: [{
      produtoId: new mongoose.Types.ObjectId(), nomeProduto: "Shampoo Neutro 5L",
      quantidade: 10, quantidadeSeparada: 0, situacaoSeparacao: "pendente", valorUnitario: 10, subtotal: 100,
    }],
    valorTotal: 100,
    status,
    conferenciaObrigatoria: true,
    fechamentoLogisticoObrigatorio: true,
    ...extra,
  });
};

const statusVisivel = (pedido) => (
  pedido.status === "retirado" ? "retirado" : pedido.entregaFinalizada ? "entregue" : pedido.status
);

test("envio direto do Admin seguido da confirmação do distribuidor fica Entregue para todos os perfis", async () => {
  const admin = await criarUsuario("admin");
  const vendedor = await criarUsuario("vendedor");
  const comercial = await criarUsuario("comercial");
  const logistica = await criarUsuario("logistica");
  const cliente = await criarUsuario("cliente", { vendedorResponsavelId: vendedor._id });
  const pedido = await criarPedido(cliente, "aprovado");

  const envio = await chamar(admin, "PATCH", `/pedidos/${pedido._id}/marcar-enviado`);
  assert.equal(envio.status, 200);
  assert.equal(envio.body.pedido.status, "enviado");

  const confirmacao = await chamar(cliente, "PATCH", `/pedidos/${pedido._id}/confirmar-recebimento`);
  assert.equal(confirmacao.status, 200);
  assert.equal(confirmacao.body.pedido.status, "entregue");

  const persistido = await Pedido.findById(pedido._id).select("+historicoStatus").lean();
  assert.equal(persistido.status, "entregue");
  assert.ok(persistido.dataEntrega instanceof Date);
  assert.deepEqual(persistido.historicoStatus.map((entrada) => entrada.novoStatus), ["enviado", "entregue"]);
  assert.equal(persistido.historicoStatus[0].acao, "envio_direto_admin");

  // Nova sessão de cada perfil: nada depende do estado local do navegador.
  for (const usuario of [admin, comercial, vendedor]) {
    const lista = await chamar(usuario, "GET", "/pedidos");
    assert.equal(lista.status, 200, usuario.tipo);
    const item = lista.body.find((entrada) => entrada._id === String(pedido._id));
    assert.equal(statusVisivel(item), "entregue", usuario.tipo);
    assert.equal(item.status, "entregue", usuario.tipo);
    const detalhe = await chamar(usuario, "GET", `/pedidos/${pedido._id}`);
    assert.equal(detalhe.body.status, "entregue", usuario.tipo);
    assert.ok(detalhe.body.dataEntrega, usuario.tipo);
  }

  const detalheAdmin = await chamar(admin, "GET", `/logistica/pedidos/${pedido._id}`);
  assert.equal(detalheAdmin.body.pedido.status, "entregue");
  assert.equal(detalheAdmin.body.pedido.entregaFinalizada, true);
  assert.deepEqual(detalheAdmin.body.transicoesPermitidas, []);

  const listaLogistica = await chamar(logistica, "GET", "/logistica/pedidos?status=entregue");
  assert.deepEqual(listaLogistica.body.pedidos.map((entrada) => entrada.numeroPedido), [pedido.numeroPedido]);
  assert.equal((await chamar(logistica, "GET", "/logistica/pedidos?aguardandoAcao=true")).body.pedidos.length, 0);

  const meus = await chamar(cliente, "GET", "/pedidos/meus");
  assert.equal(meus.body[0].status, "entregue");

  const dashboard = await chamar(admin, "GET", "/dashboard");
  assert.deepEqual(dashboard.body.pedidosPorStatus.map((entrada) => [entrada.status, entrada.total]), [["entregue", 1]]);

  const repetida = await chamar(cliente, "PATCH", `/pedidos/${pedido._id}/confirmar-recebimento`);
  assert.equal(repetida.status, 409);
  const novoEnvio = await chamar(admin, "PATCH", `/pedidos/${pedido._id}/marcar-enviado`);
  assert.equal(novoEnvio.status, 409);
  assert.equal((await Pedido.findById(pedido._id).lean()).status, "entregue");
});

test("fluxo normal até a confirmação mantém Entregue e a data de entrega", async () => {
  const admin = await criarUsuario("admin");
  const cliente = await criarUsuario("cliente");
  const pedido = await criarPedido(cliente, "faturado", {
    numeroNotaFiscal: "123", dataFaturamento: new Date("2026-11-18T12:00:00Z"),
  });
  const versao = (await Pedido.findById(pedido._id).lean()).__v;
  const envio = await chamar(admin, "PATCH", `/logistica/pedidos/${pedido._id}`, {
    versaoPedido: versao, status: "enviado", dataEnvio: "2026-11-19",
  });
  assert.equal(envio.status, 200, JSON.stringify(envio.body));
  const confirmacao = await chamar(cliente, "PATCH", `/pedidos/${pedido._id}/confirmar-recebimento`);
  assert.equal(confirmacao.status, 200);
  const lista = await chamar(admin, "GET", "/pedidos");
  assert.equal(lista.body[0].status, "entregue");
  assert.ok(lista.body[0].dataEntrega);
});

test("outro distribuidor não confirma o recebimento e o Admin não marca Entregue diretamente", async () => {
  const admin = await criarUsuario("admin");
  const cliente = await criarUsuario("cliente");
  const outro = await criarUsuario("cliente");
  const pedido = await criarPedido(cliente, "enviado", { dataEnvio: new Date() });
  assert.equal((await chamar(outro, "PATCH", `/pedidos/${pedido._id}/confirmar-recebimento`)).status, 403);
  assert.equal((await chamar(admin, "PUT", `/pedidos/${pedido._id}/status`, { status: "entregue" })).status, 409);
  assert.equal((await Pedido.findById(pedido._id).lean()).status, "enviado");
});
