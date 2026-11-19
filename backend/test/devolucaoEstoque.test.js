// Excedente e devolução ao estoque após alterações em pedidos em separação.
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import Pedido from "../src/models/Pedido.js";
import Usuario from "../src/models/Usuario.js";
import Produto from "../src/models/Produto.js";
import TabelaPreco from "../src/models/TabelaPreco.js";
import PrecoProduto from "../src/models/PrecoProduto.js";
import OperadorLogistica from "../src/models/OperadorLogistica.js";
import pedidoRouter from "../src/routes/pedidoRoutes.js";
import logisticaRouter from "../src/routes/logisticaRoutes.js";
import { signOperatorContext } from "../src/utils/operadorLogistica.js";

process.env.JWT_SECRET ||= "segredo-de-teste-com-mais-de-32-caracteres!!";

let replSet;
let server;
let base;
let seq = 0;

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: "devolucao-estoque" });
  const app = express();
  app.use(express.json());
  app.use("/api/pedidos", pedidoRouter);
  app.use("/api/logistica", logisticaRouter);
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
  await Promise.all([Pedido.syncIndexes(), PrecoProduto.syncIndexes()]);
});

const usuario = (tipo, extra = {}) => {
  seq += 1;
  return Usuario.create({
    nomeResponsavel: `${tipo} ${seq}`,
    nomeFantasia: tipo === "cliente" ? `Distribuidora ${seq}` : undefined,
    email: `${tipo}${seq}@devolucao.local`, senha: "hash", tipo, statusCadastro: "aprovado", ...extra,
  });
};

const chamar = async (pessoa, metodo, caminho, corpo, headers = {}) => {
  const token = jwt.sign({ id: String(pessoa._id), tipo: pessoa.tipo, tokenVersion: 0 }, process.env.JWT_SECRET);
  const r = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...headers },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
  });
  const texto = await r.text();
  return { status: r.status, body: texto ? JSON.parse(texto) : null };
};

async function cenario() {
  const admin = await usuario("admin");
  const comercial = await usuario("comercial");
  const logistica = await usuario("logistica");
  const tabela = await TabelaPreco.create({ nome: `Tabela ${++seq}` });
  const cliente = await usuario("cliente", { tabelaPrecoId: tabela._id });
  const produtos = await Produto.insertMany(["A", "B"].map((n) => ({ nome: `Produto ${n}`, linha: "L", categoria: "C", ativo: true })));
  await PrecoProduto.insertMany(produtos.map((p) => ({ produtoId: p._id, tabelaPrecoId: tabela._id, valor: 10 })));
  const operador = await OperadorLogistica.create({ nome: "Operador Caio", pinHash: "x", ativo: true, createdBy: admin._id, updatedBy: admin._id });
  const ctx = (id) => ({ "X-Operador-Contexto": signOperatorContext({ operadorId: operador._id, pedidoId: id, usuarioId: logistica._id }) });
  const versao = async (id) => Number((await Pedido.findById(id).lean()).__v || 0);
  const corpoItens = (q) => q.map(([i, quantidade]) => ({ produtoId: String(produtos[i]._id), quantidade }));
  const patch = async (id, corpo) => chamar(logistica, "PATCH", `/logistica/pedidos/${id}`, { versaoPedido: await versao(id), ...corpo }, ctx(id));
  const separar = (id, q, extra = {}) => patch(id, { separacaoItens: q.map(([i, quantidadeSeparada]) => ({ produtoId: String(produtos[i]._id), quantidadeSeparada })), ...extra });
  const editar = async (id, q) => chamar(comercial, "PUT", `/pedidos/${id}`, { itens: corpoItens(q), versaoPedido: await versao(id) });
  const emSeparacao = async (q, separado) => {
    const criado = await chamar(cliente, "POST", "/pedidos", { itens: corpoItens(q) });
    const id = criado.body.pedido._id;
    assert.equal((await chamar(admin, "PATCH", `/pedidos/${id}/aprovar`)).status, 200);
    assert.equal((await patch(id, { status: "separando" })).status, 200);
    assert.equal((await separar(id, separado)).status, 200);
    return id;
  };
  const conferir = async (id, q) => {
    assert.equal((await patch(id, { conferencia: { acao: "iniciar" } })).status, 200);
    return patch(id, { conferencia: { acao: "concluir", itens: q.map(([i, quantidadeConferida]) => ({ produtoId: String(produtos[i]._id), quantidadeConferida })) } });
  };
  return { admin, comercial, logistica, cliente, produtos, operador, ctx, patch, separar, editar, emSeparacao, conferir };
}

test("excedente: quantidade a devolver visível, conclusão bloqueada, regularização rastreável", async () => {
  const s = await cenario();
  const id = await s.emSeparacao([[0, 10]], [[0, 8]]);
  assert.equal((await s.editar(id, [[0, 5]])).status, 200);

  const detalhe = (await chamar(s.logistica, "GET", `/logistica/pedidos/${id}`, null, s.ctx(id))).body.pedido;
  const item = detalhe.itens[0];
  assert.deepEqual([item.quantidadeSolicitada, item.quantidadeSeparada, item.quantidadeExcedenteSeparacao, item.situacaoSeparacao], [5, 8, 3, "excedente"]);
  assert.ok(detalhe.ocorrencias.some((o) => /Devolver ao estoque 3 un\./.test(o.conteudo)));
  assert.equal((await s.patch(id, { status: "separado" })).status, 409, "separação não conclui com excedente");
  assert.equal((await s.separar(id, [[0, 2.5]])).status, 400, "quantidade separada precisa ser inteira");

  // Ver o aviso e dar ciência não regulariza nada.
  const revisao = (await Pedido.findById(id).lean()).alertaLogistica.revisao;
  assert.equal((await chamar(s.logistica, "POST", `/logistica/pedidos/${id}/alteracoes/ciencia`, { revisao }, s.ctx(id))).status, 200);
  assert.equal((await Pedido.findById(id).lean()).itens[0].quantidadeSeparada, 8, "ciência não presume devolução");
  assert.equal((await s.patch(id, { status: "separado" })).status, 409);

  // Regularização explícita pelo operador.
  const regularizado = await s.separar(id, [[0, 5]], { status: "separado" });
  assert.equal(regularizado.status, 200);
  const final = await Pedido.findById(id).select("+ocorrencias +historicoAlteracoes").lean();
  assert.equal(final.itens[0].quantidadeSeparada, 5);
  const correcao = final.ocorrencias.find((o) => /solicitado 5, separado 5/.test(o.conteudo));
  assert.equal(correcao.operadorNome, "Operador Caio", "correção registrada com o operador");
  assert.equal(final.historicoAlteracoes.at(-1).itens[0].quantidadeSeparadaNoMomento, 8);
  assert.equal((await s.conferir(id, [[0, 5]])).status, 200);
});

test("item removido com unidades separadas: devolução pendente até confirmação explícita", async () => {
  const s = await cenario();
  const id = await s.emSeparacao([[0, 4], [1, 6]], [[0, 4], [1, 6]]);
  assert.equal((await s.editar(id, [[0, 4]])).status, 200);
  let pedido = await Pedido.findById(id).lean();
  assert.equal(pedido.devolucoesEstoque.length, 1);
  const devolucao = pedido.devolucoesEstoque[0];
  assert.deepEqual([devolucao.nomeProduto, devolucao.quantidade, devolucao.status, devolucao.motivo], ["Produto B", 6, "pendente", "item_removido"]);

  // Ciência da alteração não confirma a devolução.
  await chamar(s.logistica, "POST", `/logistica/pedidos/${id}/alteracoes/ciencia`, { revisao: pedido.alertaLogistica.revisao }, s.ctx(id));
  assert.equal((await Pedido.findById(id).lean()).devolucoesEstoque[0].status, "pendente");

  // Separação do restante pode terminar, mas conferência, faturamento e retirada aguardam.
  assert.equal((await s.patch(id, { status: "separado" })).status, 200);
  const conferencia = await s.conferir(id, [[0, 4]]);
  assert.equal(conferencia.status, 409);
  assert.match(conferencia.body.message, /Confirme a devolução ao estoque \(6 un\. de Produto B\)/);
  const detalhe = await chamar(s.admin, "GET", `/logistica/pedidos/${id}`);
  assert.ok(!detalhe.body.transicoesPermitidas.includes("faturado"));
  assert.equal((await chamar(s.admin, "PATCH", `/pedidos/${id}/retirar`)).status, 409);

  // Permissões e validações.
  const rota = `/logistica/pedidos/${id}/devolucoes/${devolucao._id}/confirmar`;
  for (const pessoa of [s.comercial, s.cliente]) assert.equal((await chamar(pessoa, "POST", rota, {})).status, 403);
  assert.equal((await chamar(s.logistica, "POST", rota, {})).status, 428, "sem operador identificado");
  assert.equal((await chamar(s.logistica, "POST", `/logistica/pedidos/${id}/devolucoes/abc/confirmar`, {}, s.ctx(id))).status, 400);
  assert.equal((await chamar(s.logistica, "POST", `/logistica/pedidos/${id}/devolucoes/${new mongoose.Types.ObjectId()}/confirmar`, {}, s.ctx(id))).status, 404);

  // Confirmações simultâneas: um único registro.
  const [a, b] = await Promise.all([
    chamar(s.logistica, "POST", rota, {}, s.ctx(id)),
    chamar(s.admin, "POST", rota, {}),
  ]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  pedido = await Pedido.findById(id).select("+ocorrencias").lean();
  assert.equal(pedido.devolucoesEstoque[0].status, "concluida");
  assert.ok(pedido.devolucoesEstoque[0].concluidaPor.usuarioId);
  assert.equal(pedido.ocorrencias.filter((o) => /Devolução ao estoque confirmada/.test(o.conteudo)).length, 1);

  // Agora a conferência conclui (reiniciando a que estava em andamento).
  const concluir = await s.patch(id, { conferencia: { acao: "concluir", itens: [{ produtoId: String(s.produtos[0]._id), quantidadeConferida: 4 }] } });
  assert.equal(concluir.status, 200, JSON.stringify(concluir.body));
  assert.equal(concluir.body.pedido.conferencia.status, "concluida");

  // Distribuidor não vê o controle interno.
  const meus = await chamar(s.cliente, "GET", "/pedidos/meus");
  assert.equal(Object.hasOwn(meus.body[0], "devolucoesEstoque"), false);
});

test("pedidos sem devolução e históricos sem o campo seguem o fluxo normal", async () => {
  const s = await cenario();
  const id = await s.emSeparacao([[0, 2]], [[0, 2]]);
  assert.equal((await s.patch(id, { status: "separado" })).status, 200);
  assert.equal((await s.conferir(id, [[0, 2]])).status, 200);
  const legado = await Pedido.collection.insertOne({
    numeroPedido: "LEG-1", clienteId: s.cliente._id, tabelaPrecoId: new mongoose.Types.ObjectId(), dia: 1, mes: 1, ano: 2026,
    itens: [{ produtoId: s.produtos[0]._id, nomeProduto: "Produto A", quantidade: 2, quantidadeSeparada: 2, valorUnitario: 1, subtotal: 2 }],
    valorTotal: 2, status: "separado", numeroNotaFiscal: "1", dataFaturamento: new Date(), createdAt: new Date(), updatedAt: new Date(),
  });
  const faturar = await chamar(s.admin, "PATCH", `/logistica/pedidos/${legado.insertedId}`, { versaoPedido: 0, status: "faturado" });
  assert.equal(faturar.status, 200, JSON.stringify(faturar.body));
});
