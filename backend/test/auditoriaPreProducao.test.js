// Auditoria pré-produção da atualização operacional (nov/2026).
// Banco MongoDB em memória; nenhum dado real é lido ou alterado.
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
import ContadorPedido from "../src/models/ContadorPedido.js";
import NatalConta from "../src/models/NatalConta.js";
import NatalAuditoria from "../src/models/NatalAuditoria.js";
import NatalLote from "../src/models/NatalLote.js";
import NatalMovimentoCupom from "../src/models/NatalMovimentoCupom.js";
import { NatalCampanhaEstado } from "../src/models/NatalCampanhaEstado.js";
import pedidoRouter from "../src/routes/pedidoRoutes.js";
import logisticaRouter from "../src/routes/logisticaRoutes.js";
import { signOperatorContext } from "../src/utils/operadorLogistica.js";
import { gerarNumeroPedido, prefixoNumeroPedido } from "../src/utils/gerarNumeroPedido.js";
import { resetIndicesNatalParaTestes } from "../src/services/natalBaseService.js";

process.env.JWT_SECRET ||= "segredo-de-teste-com-mais-de-32-caracteres!!";

let replSet;
let server;
let base;
let seq = 0;

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: "auditoria-pre-producao" });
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
  resetIndicesNatalParaTestes();
  await Promise.all([Pedido.syncIndexes(), PrecoProduto.syncIndexes()]);
  await NatalCampanhaEstado.create({ _id: "natal-2026", modoCumulativo: "ativo" });
});

const usuario = (tipo, extra = {}) => {
  seq += 1;
  return Usuario.create({
    nomeResponsavel: `${tipo} ${seq}`,
    nomeFantasia: tipo === "cliente" ? `Distribuidora ${seq}` : undefined,
    razaoSocial: tipo === "cliente" ? `Distribuidora ${seq} LTDA` : undefined,
    email: `${tipo}${seq}@auditoria.local`,
    senha: "hash",
    tipo,
    statusCadastro: "aprovado",
    ...extra,
  });
};

const chamar = async (pessoa, metodo, caminho, corpo, headers = {}) => {
  const token = jwt.sign({ id: String(pessoa._id), tipo: pessoa.tipo, tokenVersion: 0 }, process.env.JWT_SECRET);
  const resposta = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...headers },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
  });
  const texto = await resposta.text();
  return { status: resposta.status, body: texto ? JSON.parse(texto) : null };
};

async function cenario({ precos = [10, 20, 30, 40] } = {}) {
  const admin = await usuario("admin");
  const comercial = await usuario("comercial");
  const logistica = await usuario("logistica");
  const tabela = await TabelaPreco.create({ nome: `Tabela ${++seq}` });
  const cliente = await usuario("cliente", { tabelaPrecoId: tabela._id });
  const produtos = await Produto.insertMany(precos.map((_, i) => ({ nome: `Produto ${String.fromCharCode(65 + i)}`, linha: "L", categoria: "C", ativo: true })));
  await PrecoProduto.insertMany(produtos.map((produto, i) => ({ produtoId: produto._id, tabelaPrecoId: tabela._id, valor: precos[i] })));
  const operador = await OperadorLogistica.create({ nome: "Operadora Bia", pinHash: "x", ativo: true, createdBy: admin._id, updatedBy: admin._id });
  const ctx = (pedidoId) => ({ "X-Operador-Contexto": signOperatorContext({ operadorId: operador._id, pedidoId, usuarioId: logistica._id }) });
  const versao = async (id) => Number((await Pedido.findById(id).lean()).__v || 0);
  const itensBody = (q) => q.map(([i, quantidade]) => ({ produtoId: String(produtos[i]._id), quantidade }));
  const criar = async (q) => {
    const r = await chamar(cliente, "POST", "/pedidos", { itens: itensBody(q) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.pedido._id;
  };
  const aprovar = async (id) => assert.equal((await chamar(admin, "PATCH", `/pedidos/${id}/aprovar`)).status, 200);
  const logisticaPatch = async (id, corpo) => chamar(logistica, "PATCH", `/logistica/pedidos/${id}`, { versaoPedido: await versao(id), ...corpo }, ctx(id));
  const separar = (id, q, extra = {}) => logisticaPatch(id, { separacaoItens: q.map(([i, quantidadeSeparada]) => ({ produtoId: String(produtos[i]._id), quantidadeSeparada })), ...extra });
  const editar = async (id, q, por = comercial) => chamar(por, "PUT", `/pedidos/${id}`, { itens: itensBody(q), versaoPedido: await versao(id) });
  const emSeparacao = async (q, separado) => {
    const id = await criar(q);
    await aprovar(id);
    assert.equal((await logisticaPatch(id, { status: "separando" })).status, 200);
    if (separado) assert.equal((await separar(id, separado)).status, 200);
    return id;
  };
  const conferido = async (q) => {
    const id = await emSeparacao(q, q);
    assert.equal((await logisticaPatch(id, { status: "separado" })).status, 200);
    assert.equal((await logisticaPatch(id, { conferencia: { acao: "iniciar" } })).status, 200);
    const r = await logisticaPatch(id, { conferencia: { acao: "concluir", itens: q.map(([i, quantidadeConferida]) => ({ produtoId: String(produtos[i]._id), quantidadeConferida })) } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.pedido.conferencia.status, "concluida");
    return id;
  };
  const dashboard = async () => (await chamar(logistica, "GET", "/logistica/dashboard")).body.metricas.pedidosAlterados;
  const necessidade = async (visao, params = "") => (await chamar(logistica, "GET", `/logistica/necessidade-producao?visao=${visao}${params.includes("limite=") ? "" : "&limite=50"}${params}`)).body;
  const item = async (id, i) => (await Pedido.findById(id).lean()).itens.find((it) => String(it.produtoId) === String(produtos[i]._id));
  const detalheLogistica = async (id) => (await chamar(logistica, "GET", `/logistica/pedidos/${id}`, null, ctx(id))).body.pedido;
  return { admin, comercial, logistica, cliente, produtos, ctx, versao, criar, aprovar, logisticaPatch, separar, editar, emSeparacao, conferido, dashboard, necessidade, item, detalheLogistica };
}

// ---------- 3. Integridade dos pedidos durante alterações ----------

test("Cenário A: 10 pedidas, 6 separadas, comercial altera para 15", async () => {
  const s = await cenario();
  const id = await s.emSeparacao([[0, 10]], [[0, 6]]);
  assert.equal((await s.editar(id, [[0, 15]])).status, 200);
  const it = await s.item(id, 0);
  assert.equal(it.quantidade, 15);
  assert.equal(it.quantidadeSeparada, 6);
  const produto = (await s.necessidade("produtos")).registros[0];
  assert.equal(produto.quantidadeFaltante, 9);
  assert.equal(produto.pedidos[0].quantidadeSeparada, 6);
  assert.equal(await s.dashboard(), 1);
  const detalhe = await s.detalheLogistica(id);
  assert.equal(detalhe.alteracaoLogisticaPendente, true);
  assert.equal(detalhe.alteracoesNaoConferidas[0].itens[0].quantidadeSeparadaNoMomento, 6);

  // Pedido já conferido: a conferência vai para o histórico e a separação reabre.
  const conferido = await s.conferido([[1, 4]]);
  assert.equal((await s.editar(conferido, [[1, 7]])).status, 200);
  const persistido = await Pedido.findById(conferido).select("+historicoConferencias").lean();
  assert.equal(persistido.status, "separando");
  assert.equal(persistido.historicoConferencias.length, 1);
  assert.equal(persistido.historicoConferencias[0].conferencia.status, "concluida");
  assert.equal(persistido.itens[0].quantidadeSeparada, 4);
  assert.equal(persistido.conferencia, undefined, "conferência atual precisa ser refeita");
  assert.equal(await s.dashboard(), 2);
});

test("Cenário B: 10 pedidas, 8 separadas, reduz para 5 — excedente tratado explicitamente", async () => {
  const s = await cenario();
  const id = await s.emSeparacao([[0, 10]], [[0, 8]]);
  assert.equal((await s.editar(id, [[0, 5]])).status, 200);
  const it = await s.item(id, 0);
  assert.deepEqual([it.quantidade, it.quantidadeSeparada, it.situacaoSeparacao], [5, 8, "excedente"]);
  assert.equal((await s.necessidade("produtos")).resumo.quantidadeFaltante, 0, "excedente não vira falta negativa nem positiva");

  const detalhe = await s.detalheLogistica(id);
  const ocorrencia = (detalhe.ocorrencias || []).find((o) => /devolver/i.test(o.conteudo));
  assert.ok(ocorrencia, "Logística recebe instrução explícita para devolver o excedente");
  assert.match(ocorrencia.conteudo, /3 un\./);

  const bloqueio = await s.logisticaPatch(id, { status: "separado" });
  assert.equal(bloqueio.status, 409);
  assert.equal(bloqueio.body.itens[0].tipo, "quantidade_excedente");
  assert.equal((await s.separar(id, [[0, 9]])).status, 409, "não aceita separado acima do pedido");
  assert.equal((await s.separar(id, [[0, 5]], { status: "separado" })).status, 200);
  assert.equal((await Pedido.findById(id).lean()).status, "separado");

  // Pedido já separado e conferido: redução reabre a separação.
  const conferido = await s.conferido([[1, 10]]);
  assert.equal((await s.editar(conferido, [[1, 5]])).status, 200);
  const reaberto = await Pedido.findById(conferido).lean();
  assert.equal(reaberto.status, "separando");
  assert.equal(reaberto.itens[0].situacaoSeparacao, "excedente");
});

test("Cenário C: produto novo com 12 em pedido em separação e em pedido conferido", async () => {
  const s = await cenario();
  const id = await s.emSeparacao([[0, 4]], [[0, 4]]);
  assert.equal((await s.editar(id, [[0, 4], [2, 12]])).status, 200);
  const novo = await s.item(id, 2);
  assert.deepEqual([novo.quantidade, novo.quantidadeSeparada, novo.situacaoSeparacao], [12, 0, "pendente"]);
  const necessidade = await s.necessidade("produtos");
  assert.deepEqual(necessidade.registros.map((p) => [p.nomeProduto, p.quantidadeFaltante]), [["Produto C", 12]]);
  assert.equal(await s.dashboard(), 1);

  const conferido = await s.conferido([[1, 3]]);
  assert.equal((await s.editar(conferido, [[1, 3], [2, 12]])).status, 200);
  const reaberto = await Pedido.findById(conferido).lean();
  assert.equal(reaberto.status, "separando", "deixa de estar integralmente conferido");
  assert.equal(reaberto.conferencia, undefined);
  assert.equal(await s.dashboard(), 2);
  assert.equal((await s.necessidade("produtos")).resumo.quantidadeFaltante, 24);
});

test("Cenário D: remover produto com unidades separadas deixa rastro e instrução de devolução", async () => {
  const s = await cenario();
  const id = await s.emSeparacao([[0, 10], [1, 6]], [[0, 10], [1, 6]]);
  assert.equal((await s.editar(id, [[0, 10]])).status, 200);
  const persistido = await Pedido.findById(id).select("+historicoAlteracoes").lean();
  assert.equal(persistido.itens.length, 1);
  const remocao = persistido.historicoAlteracoes.at(-1).itens.find((i) => i.tipo === "removido");
  assert.equal(remocao.quantidadeSeparadaNoMomento, 6);
  const detalhe = await s.detalheLogistica(id);
  assert.equal(detalhe.alteracaoLogisticaPendente, true);
  assert.ok((detalhe.ocorrencias || []).some((o) => /Produto B/.test(o.conteudo) && /devolver/i.test(o.conteudo) && /6 un\./.test(o.conteudo)));
  // A separação do item restante continua válida e o pedido pode avançar.
  assert.equal((await s.logisticaPatch(id, { status: "separado" })).status, 200);
});

test("Cenário E: conferência concorrente com edição comercial e ciência simultânea à edição", async () => {
  const s = await cenario();
  const id = await s.emSeparacao([[0, 5]], [[0, 5]]);
  assert.equal((await s.logisticaPatch(id, { status: "separado" })).status, 200);
  assert.equal((await s.logisticaPatch(id, { conferencia: { acao: "iniciar" } })).status, 200);
  const versaoVistaPelaLogistica = await s.versao(id);

  assert.equal((await s.editar(id, [[0, 8]])).status, 200);
  const antiga = await chamar(s.logistica, "PATCH", `/logistica/pedidos/${id}`, {
    versaoPedido: versaoVistaPelaLogistica,
    conferencia: { acao: "concluir", itens: [{ produtoId: String(s.produtos[0]._id), quantidadeConferida: 5 }] },
  }, s.ctx(id));
  assert.equal(antiga.status, 409, "versão anterior não conclui a conferência");
  const atual = await Pedido.findById(id).lean();
  assert.equal(atual.itens[0].quantidade, 8, "edição comercial preservada");
  assert.equal(atual.status, "separando");
  const comVersaoNova = await s.logisticaPatch(id, { conferencia: { acao: "concluir", itens: [{ produtoId: String(s.produtos[0]._id), quantidadeConferida: 5 }] } });
  assert.equal(comVersaoNova.status, 409);

  // Ciência e edição ao mesmo tempo, várias rodadas: nunca some uma alteração.
  for (let rodada = 0; rodada < 12; rodada += 1) {
    const antes = await Pedido.findById(id).lean();
    const revisaoVista = antes.alertaLogistica.revisao;
    const novaQuantidade = 8 + rodada + 1;
    const [ciencia, edicao] = await Promise.all([
      chamar(s.logistica, "POST", `/logistica/pedidos/${id}/alteracoes/ciencia`, { revisao: revisaoVista }, s.ctx(id)),
      s.editar(id, [[0, novaQuantidade]]),
    ]);
    const depois = await Pedido.findById(id).select("+historicoAlteracoes").lean();
    const alerta = depois.alertaLogistica;
    assert.ok([200, 409].includes(ciencia.status), `ciência ${ciencia.status}`);
    assert.ok([200, 409].includes(edicao.status), `edição ${edicao.status}`);
    if (edicao.status === 200) {
      assert.equal(depois.itens[0].quantidade, novaQuantidade);
      assert.equal(alerta.pendente, true, "edição aceita sempre deixa o pedido pendente");
      assert.ok(alerta.revisao > alerta.revisaoConferida);
    } else {
      assert.equal(depois.itens[0].quantidade, antes.itens[0].quantidade, "edição recusada não grava nada");
    }
    assert.equal(alerta.pendente, alerta.revisao > alerta.revisaoConferida, "estado do alerta coerente");
    const revisoes = depois.historicoAlteracoes.map((h) => h.revisaoLogistica).filter(Boolean);
    assert.equal(revisoes.length, alerta.revisao, "uma revisão por alteração, sem lacunas");
    if (!alerta.pendente) {
      // garante nova alteração para a próxima rodada
      assert.equal((await s.editar(id, [[0, 100 + rodada]])).status, 200);
    }
  }
});

test("Pedidos alterados: abrir o pedido não limpa o alerta; ciência por PIN; pedidos históricos sem alerta", async () => {
  const s = await cenario();
  // Pedido histórico gravado antes da atualização (sem campos novos), já em separação e editado.
  const historico = await Pedido.collection.insertOne({
    numeroPedido: "HIST-0001", clienteId: s.cliente._id, tabelaPrecoId: new mongoose.Types.ObjectId(), dia: 1, mes: 10, ano: 2026,
    itens: [{ produtoId: s.produtos[0]._id, nomeProduto: "Produto A", quantidade: 3, quantidadeSeparada: 1, valorUnitario: 10, subtotal: 30 }],
    valorTotal: 30, status: "separando", historicoAlteracoes: [{ alteradoEm: new Date(), usuarioId: s.admin._id, usuarioTipo: "admin", versaoOperacionalAnterior: 1, versaoOperacionalNova: 2, totalAnterior: 20, totalNovo: 30, itens: [] }],
    createdAt: new Date(), updatedAt: new Date(),
  });
  assert.equal(await s.dashboard(), 0, "histórico não é marcado em massa");
  const lista = await chamar(s.logistica, "GET", "/logistica/pedidos?alterados=true");
  assert.equal(lista.body.pedidos.length, 0);
  const detalheHistorico = await s.detalheLogistica(historico.insertedId);
  assert.equal(detalheHistorico.alteracaoLogisticaPendente, false);
  assert.deepEqual(detalheHistorico.alteracoesNaoConferidas, []);

  const id = await s.emSeparacao([[0, 2]]);
  await s.editar(id, [[0, 3]]);
  for (let i = 0; i < 3; i += 1) await s.detalheLogistica(id);
  assert.equal(await s.dashboard(), 1);
  // Token de operador de outro pedido não serve.
  const outro = await s.emSeparacao([[1, 1]]);
  assert.equal((await chamar(s.logistica, "POST", `/logistica/pedidos/${id}/alteracoes/ciencia`, { revisao: 1 }, s.ctx(outro))).status, 428);
  for (const invalido of [{}, { revisao: "abc" }, { revisao: 0 }, { revisao: 1.5 }]) {
    assert.equal((await chamar(s.logistica, "POST", `/logistica/pedidos/${id}/alteracoes/ciencia`, invalido, s.ctx(id))).status, 400);
  }
  assert.equal((await chamar(s.logistica, "POST", "/logistica/pedidos/nao-e-id/alteracoes/ciencia", { revisao: 1 }, s.ctx(id))).status, 400);
  const ok = await chamar(s.logistica, "POST", `/logistica/pedidos/${id}/alteracoes/ciencia`, { revisao: 1 }, s.ctx(id));
  assert.equal(ok.status, 200);
  assert.equal(await s.dashboard(), 0);
  // Pedido cancelado com alerta pendente deixa de contar.
  await s.editar(outro, [[1, 2]]);
  assert.equal(await s.dashboard(), 1);
  assert.equal((await chamar(s.admin, "PUT", `/pedidos/${outro}/status`, { status: "cancelado" })).status, 200);
  assert.equal(await s.dashboard(), 0);
});

// ---------- 5. Necessidade de Produção: referência independente ----------

// Referência escrita do zero sobre os documentos brutos do banco.
const referenciaNecessidade = (docs) => {
  const produtos = new Map();
  const pedidos = new Map();
  for (const pedido of docs) {
    if (pedido.status !== "separando") continue;
    if (pedido.dataEntrega instanceof Date || pedido.retiradoEm instanceof Date) continue;
    if ((pedido.historicoStatus || []).some((h) => h.novoStatus === "entregue" || h.novoStatus === "retirado")) continue;
    for (const item of pedido.itens || []) {
      const separado = typeof item.quantidadeSeparada === "number" ? item.quantidadeSeparada : 0;
      const falta = Math.max(item.quantidade - separado, 0);
      if (falta <= 0) continue;
      const p = produtos.get(String(item.produtoId)) || { falta: 0, pedidos: new Set() };
      p.falta += falta;
      p.pedidos.add(String(pedido._id));
      produtos.set(String(item.produtoId), p);
      const o = pedidos.get(String(pedido._id)) || { falta: 0, produtos: new Set() };
      o.falta += falta;
      o.produtos.add(String(item.produtoId));
      pedidos.set(String(pedido._id), o);
    }
  }
  return { produtos, pedidos, total: [...produtos.values()].reduce((t, p) => t + p.falta, 0) };
};

test("Necessidade: agregação confere com referência independente em todos os estados e páginas", async () => {
  const s = await cenario();
  const tabelaPrecoId = new mongoose.Types.ObjectId();
  let semente = 7;
  const aleatorio = (max) => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente % max; };
  const status = ["separando", "separando", "separando", "aprovado", "cancelado", "faturado", "enviado", "entregue", "separado", "aguardando_aprovacao"];
  const docs = [];
  for (let i = 0; i < 90; i += 1) {
    const st = status[i % status.length];
    const itens = Array.from({ length: 1 + aleatorio(4) }, (_, j) => {
      const quantidade = 1 + aleatorio(20);
      const modo = aleatorio(4); // 0: sem separação, 1: parcial, 2: total, 3: zero explícito
      return {
        produtoId: s.produtos[(i + j) % 4]._id, nomeProduto: `Produto ${String.fromCharCode(65 + ((i + j) % 4))}`, quantidade,
        ...(modo === 1 ? { quantidadeSeparada: aleatorio(quantidade) } : modo === 2 ? { quantidadeSeparada: quantidade } : modo === 3 ? { quantidadeSeparada: 0 } : {}),
        valorUnitario: 1, subtotal: quantidade,
      };
    });
    docs.push({
      numeroPedido: `REF-${String(i).padStart(4, "0")}`, clienteId: s.cliente._id, nomeFantasiaCliente: `Cliente ${i % 7}`,
      tabelaPrecoId, dia: 1, mes: 11, ano: 2026, itens, valorTotal: 1, status: st, createdAt: new Date(Date.UTC(2026, 10, 1, 0, i)),
      ...(st === "entregue" ? { dataEntrega: new Date() } : {}),
    });
  }
  // Inconsistências históricas: separando com entrega registrada, com retirada e com histórico de entrega.
  docs.push({ ...docs[0], numeroPedido: "REF-INC-1", status: "separando", dataEntrega: new Date() });
  docs.push({ ...docs[0], numeroPedido: "REF-INC-2", status: "separando", retiradoEm: new Date() });
  docs.push({ ...docs[0], numeroPedido: "REF-INC-3", status: "separando", historicoStatus: [{ statusAnterior: "enviado", novoStatus: "entregue", alteradoEm: new Date(), usuarioId: s.admin._id, usuarioTipo: "admin" }] });
  // Linha duplicada do mesmo produto no mesmo pedido (dado legado), uma com excedente.
  docs.push({ ...docs[0], numeroPedido: "REF-DUP", status: "separando", itens: [
    { produtoId: s.produtos[0]._id, nomeProduto: "Produto A", quantidade: 5, quantidadeSeparada: 9, valorUnitario: 1, subtotal: 5 },
    { produtoId: s.produtos[0]._id, nomeProduto: "Produto A", quantidade: 4, valorUnitario: 1, subtotal: 4 },
  ] });
  await Pedido.collection.insertMany(docs.map(({ _id, ...doc }) => doc));
  const ref = referenciaNecessidade(await Pedido.collection.find({}).toArray());

  for (const visao of ["produtos", "pedidos"]) {
    const primeira = await s.necessidade(visao, "&limite=7");
    assert.equal(primeira.resumo.quantidadeFaltante, ref.total, `${visao}: total global`);
    assert.equal(primeira.resumo.quantidadeProdutos, ref.produtos.size);
    assert.equal(primeira.resumo.quantidadePedidos, ref.pedidos.size);
    const registros = [];
    for (let pagina = 1; pagina <= primeira.paginacao.totalPaginas; pagina += 1) {
      const resposta = await s.necessidade(visao, `&limite=7&pagina=${pagina}`);
      assert.deepEqual(resposta.resumo, primeira.resumo, "paginação não muda o total");
      registros.push(...resposta.registros);
    }
    assert.equal(registros.length, visao === "produtos" ? ref.produtos.size : ref.pedidos.size);
    const soma = registros.reduce((t, r) => t + r.quantidadeFaltante, 0);
    assert.equal(soma, ref.total, `${visao}: soma das páginas`);
    for (const r of registros) {
      if (visao === "produtos") {
        const esperado = ref.produtos.get(String(r.produtoId));
        assert.equal(r.quantidadeFaltante, esperado.falta);
        assert.equal(r.quantidadePedidos, esperado.pedidos.size);
        assert.equal(r.pedidos.reduce((t, p) => t + p.quantidadeFaltante, 0), esperado.falta, "detalhe soma o total do produto");
        assert.deepEqual(new Set(r.pedidos.map((p) => String(p.pedidoId))), esperado.pedidos);
      } else {
        const esperado = ref.pedidos.get(String(r._id));
        assert.equal(r.quantidadeFaltante, esperado.falta);
        assert.equal(r.quantidadeProdutos, esperado.produtos.size);
        assert.equal(r.itens.reduce((t, i) => t + i.quantidadeFaltante, 0), esperado.falta);
      }
    }
    // Ordenação estável e completa.
    const ordem = registros.map((r) => r.quantidadeFaltante);
    assert.deepEqual(ordem, [...ordem].sort((a, b) => b - a));
  }

  // Busca restringe sem alterar o resumo global.
  const busca = await s.necessidade("pedidos", "&busca=REF-000");
  assert.ok(busca.registros.every((r) => r.numeroPedido.startsWith("REF-000")));
  assert.equal(busca.resumo.quantidadeFaltante, ref.total);
  // Busca com caracteres especiais não quebra a consulta.
  assert.equal((await chamar(s.logistica, "GET", "/logistica/necessidade-producao?visao=produtos&busca=%5B(.*")).status, 200);
});

// ---------- 8. Numeração atômica ----------

test("Numeração: 100 pedidos simultâneos, pedidos antigos altos, contador atrasado e >9999", async () => {
  const s = await cenario();
  const prefixo = prefixoNumeroPedido();
  const base = { clienteId: s.cliente._id, tabelaPrecoId: new mongoose.Types.ObjectId(), dia: 1, mes: 1, ano: 2026, itens: [{ produtoId: s.produtos[0]._id, nomeProduto: "A", quantidade: 1, valorUnitario: 1, subtotal: 1 }], valorTotal: 1 };
  await Pedido.create({ ...base, numeroPedido: `${prefixo}0950` });
  await Pedido.create({ ...base, numeroPedido: "AP-01012020-9999" }); // outro dia não interfere
  // Pela API (sujeita ao limite de 60 pedidos/15 min por cliente) e direto pelo gerador.
  const criar = () => chamar(s.cliente, "POST", "/pedidos", { itens: [{ produtoId: String(s.produtos[0]._id), quantidade: 1 }] });
  const viaApi = await Promise.all(Array.from({ length: 20 }, criar));
  assert.deepEqual([...new Set(viaApi.map((r) => r.status))], [201]);
  const viaGerador = await Promise.all(Array.from({ length: 80 }, async () => {
    const numeroPedido = await gerarNumeroPedido();
    await Pedido.create({ ...base, numeroPedido });
    return numeroPedido;
  }));
  const numeros = [...viaApi.map((r) => r.body.pedido.numeroPedido), ...viaGerador]
    .map((numero) => Number(numero.slice(prefixo.length))).sort((a, b) => a - b);
  assert.deepEqual(numeros, Array.from({ length: 100 }, (_, i) => 951 + i), "sem colisão e sem salto");

  // Rollback/convivência com o backend anterior: ele numera por "maior + 1" sem
  // usar o contador. Ao voltar, o contador está atrás e realinha na colisão.
  for (const n of [1051, 1052, 1053]) await Pedido.create({ ...base, numeroPedido: `${prefixo}${n}` });
  const realinhado = await criar();
  assert.equal(realinhado.status, 201);
  assert.equal(realinhado.body.pedido.numeroPedido, `${prefixo}1054`);
  assert.equal((await ContadorPedido.findById(prefixo).lean()).seq, 1054);

  // Acima de 9999 o maior número é numérico, não alfabético.
  await ContadorPedido.deleteMany({});
  await Pedido.create({ ...base, numeroPedido: `${prefixo}10000` });
  assert.equal((await criar()).body.pedido.numeroPedido, `${prefixo}10001`);

  // Índice único impede duplicidade mesmo por escrita direta.
  await assert.rejects(Pedido.create({ ...base, numeroPedido: `${prefixo}10001` }), (e) => e.code === 11000);
});

// ---------- 6. Natal Premiado 2026 (dados sintéticos) ----------

test("Natal: aprovação única, edição recalcula, envio direto e cancelamento não alteram saldos indevidamente", async () => {
  const s = await cenario({ precos: [1000, 500, 250, 100] });
  const conta = async () => NatalConta.findOne({ clienteId: s.cliente._id }).lean();
  const auditoriasAprovacao = async (pedidoId) => (await NatalAuditoria.find({}).lean()).filter((a) => JSON.stringify(a).includes(String(pedidoId)) && /aprov/i.test(JSON.stringify(a))).length;

  const pedido = await s.criar([[0, 12]]); // R$ 12.000
  assert.equal(await conta(), null, "sem aprovação não há conta");
  await s.aprovar(pedido);
  assert.equal((await chamar(s.admin, "PATCH", `/pedidos/${pedido}/aprovar`)).status, 409, "aprovação duplicada bloqueada");
  const aposAprovacao = await conta();
  assert.equal(aposAprovacao.acumulado.cuponsDevidos, 100);
  const auditorias = await auditoriasAprovacao(pedido);

  // Pedido aprovado entra em separação e é alterado: alerta + recálculo pela regra da campanha.
  assert.equal((await s.logisticaPatch(pedido, { status: "separando" })).status, 200);
  assert.equal((await s.editar(pedido, [[0, 20]])).status, 200); // R$ 20.000
  const aposAumento = await conta();
  assert.equal(aposAumento.acumulado.cuponsDevidos, 200);
  assert.equal((await Pedido.findById(pedido).lean()).alertaLogistica.pendente, true);
  // Alteração sem mudança física/valor não mexe em cupons.
  assert.equal((await s.editar(pedido, [[0, 20]])).status, 200);
  assert.equal((await conta()).acumulado.cuponsDevidos, 200);
  assert.equal(await auditoriasAprovacao(pedido), auditorias, "edições não criam evento de aprovação");

  // Ciência da Logística não toca na campanha.
  const antesCiencia = JSON.stringify((await conta()).acumulado);
  const revisao = (await Pedido.findById(pedido).lean()).alertaLogistica.revisao;
  assert.equal((await chamar(s.logistica, "POST", `/logistica/pedidos/${pedido}/alteracoes/ciencia`, { revisao }, s.ctx(pedido))).status, 200);
  assert.equal(JSON.stringify((await conta()).acumulado), antesCiencia);

  // Envio direto de pedido não aprovado é recusado (regra de nov/2026): nada muda.
  const direto = await s.criar([[0, 30]]); // R$ 30.000
  const contaAntes = JSON.stringify((await conta()).acumulado);
  assert.equal((await chamar(s.admin, "PATCH", `/pedidos/${direto}/marcar-enviado`)).status, 409);
  assert.equal((await Pedido.findById(direto).lean()).status, "aguardando_aprovacao");
  assert.equal(JSON.stringify((await conta()).acumulado), contaAntes, "envio recusado não libera cupons");
  assert.equal(await NatalLote.countDocuments({ pedidoId: direto }), 0);
  assert.equal((await chamar(s.admin, "PUT", `/pedidos/${direto}/status`, { status: "cancelado" })).status, 200);
  assert.equal(JSON.stringify((await conta()).acumulado), contaAntes, "cancelamento de pedido nunca aprovado não mexe no saldo");

  // Cancelamento do pedido aprovado segue o fluxo de revisão da campanha.
  assert.equal((await chamar(s.admin, "PUT", `/pedidos/${pedido}/status`, { status: "cancelado" })).status, 200);
  assert.ok((await conta()).revisaoPendente, "cancelamento com benefícios concedidos exige decisão administrativa");
});

// ---------- 9. Segurança dos endpoints novos ----------

test("Segurança: autenticação, perfis, identificadores e entradas inválidas nos endpoints novos", async () => {
  const s = await cenario();
  const id = await s.emSeparacao([[0, 3]]);
  await s.editar(id, [[0, 4]]);
  const rotas = [
    ["GET", "/logistica/dashboard"],
    ["GET", "/logistica/pedidos?alterados=true"],
    ["GET", "/logistica/necessidade-producao?visao=produtos"],
    ["GET", "/logistica/necessidade-producao?visao=pedidos"],
    ["POST", `/logistica/pedidos/${id}/alteracoes/ciencia`, { revisao: 1 }],
  ];
  for (const [metodo, caminho, corpo] of rotas) {
    const semToken = await fetch(`${base}${caminho}`, { method: metodo, headers: { "Content-Type": "application/json" }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
    assert.equal(semToken.status, 401, `${metodo} ${caminho} sem token`);
    const tokenInvalido = await fetch(`${base}${caminho}`, { method: metodo, headers: { "Content-Type": "application/json", Authorization: "Bearer abc.def.ghi" }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
    assert.equal(tokenInvalido.status, 401, `${metodo} ${caminho} token inválido`);
    for (const tipo of ["cliente", "vendedor", "comercial", "marketing", "groomer"]) {
      const pessoa = await usuario(tipo);
      assert.equal((await chamar(pessoa, metodo, caminho, corpo)).status, 403, `${tipo} em ${metodo} ${caminho}`);
    }
  }
  // Logística desativada perde acesso imediatamente.
  const inativa = await usuario("logistica", { ativo: false });
  assert.equal((await chamar(inativa, "GET", "/logistica/dashboard")).status, 403);
  // Entradas inválidas.
  for (const q of ["visao=xyz", "visao=produtos&pagina=-1", "visao=produtos&limite=abc", `visao=produtos&busca=${"a".repeat(101)}`]) {
    assert.equal((await chamar(s.logistica, "GET", `/logistica/necessidade-producao?${q}`)).status, 400, q);
  }
  assert.equal((await chamar(s.logistica, "GET", "/logistica/pedidos?alterados=true&limite=500")).status, 400);
  // Ciência de pedido inexistente.
  const inexistente = new mongoose.Types.ObjectId();
  assert.equal((await chamar(s.admin, "POST", `/logistica/pedidos/${inexistente}/alteracoes/ciencia`, { revisao: 1 })).status, 404);
  // Logística não confirma pedido aguardando aprovação.
  const aguardando = await s.criar([[0, 1]]);
  assert.equal((await chamar(s.logistica, "POST", `/logistica/pedidos/${aguardando}/alteracoes/ciencia`, { revisao: 1 }, s.ctx(aguardando))).status, 403);
  // Distribuidor não vê campos internos do alerta.
  const meus = await chamar(s.cliente, "GET", "/pedidos/meus");
  for (const pedido of meus.body) {
    for (const campo of ["alertaLogistica", "historicoCienciasLogistica", "alteracaoLogisticaPendente", "alteracoesNaoConferidas"]) {
      assert.equal(Object.hasOwn(pedido, campo), false, campo);
    }
  }
});

test("Natal: edições de pedido aprovado em separação seguem a regra existente e não reescrevem histórico", async () => {
  const s = await cenario({ precos: [1000, 500, 250, 100] });
  const pedido = await s.criar([[0, 40]]); // R$ 40.000 → faixa de 400 cupons
  await s.aprovar(pedido);
  assert.equal((await s.logisticaPatch(pedido, { status: "separando" })).status, 200);
  const historicoAntes = {
    movimentos: await NatalMovimentoCupom.find({}).lean(),
    auditorias: await NatalAuditoria.find({}).lean(),
  };
  const conta = async () => NatalConta.findOne({ clienteId: s.cliente._id }).lean();
  assert.equal((await conta()).acumulado.cuponsDevidos, 400);

  // Redução que atinge benefícios exige a decisão administrativa (regra existente).
  const semDecisao = await s.editar(pedido, [[0, 35]]);
  assert.equal(semDecisao.status, 409);
  assert.equal(semDecisao.body.codigo, "revisao_beneficios_obrigatoria");
  assert.equal((await Pedido.findById(pedido).lean()).valorTotal, 40000, "nada foi salvo");
  const manter = await chamar(s.comercial, "PUT", `/pedidos/${pedido}`, {
    itens: [{ produtoId: String(s.produtos[0]._id), quantidade: 35 }],
    versaoPedido: await s.versao(pedido),
    revisaoBeneficios: { decisao: "manter", justificativa: "Redução acordada com o distribuidor, manter benefícios" },
  });
  assert.equal(manter.status, 200, JSON.stringify(manter.body));
  assert.equal(manter.body.revisaoBeneficios.decisao, "manter");
  const depois = await conta();
  assert.equal(depois.cupons.total, 400, "cupons concedidos preservados");
  assert.equal(depois.revisoes.length, 1);
  assert.equal((await Pedido.findById(pedido).lean()).alertaLogistica.pendente, true, "alteração chega à Logística");

  // Registros anteriores da campanha permanecem idênticos (só há acréscimos).
  for (const [colecao, modelo] of [["movimentos", NatalMovimentoCupom], ["auditorias", NatalAuditoria]]) {
    for (const antigo of historicoAntes[colecao]) {
      assert.deepEqual(await modelo.findById(antigo._id).lean(), antigo, `${colecao} ${antigo._id} inalterado`);
    }
  }
});
