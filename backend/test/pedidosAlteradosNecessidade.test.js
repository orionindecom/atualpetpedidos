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
import pedidoRouter from "../src/routes/pedidoRoutes.js";
import logisticaRouter from "../src/routes/logisticaRoutes.js";
import { signOperatorContext } from "../src/utils/operadorLogistica.js";
import { calcularNecessidadeProducao } from "../src/utils/necessidadeProducao.js";
import { gerarNumeroPedido, prefixoNumeroPedido } from "../src/utils/gerarNumeroPedido.js";

process.env.JWT_SECRET ||= "segredo-de-teste-com-mais-de-32-caracteres!!";

let replSet;
let server;
let base;
let sequencia = 0;

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: "pedidos-alterados" });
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

const criarUsuario = (tipo, extra = {}) => {
  sequencia += 1;
  return Usuario.create({
    nomeResponsavel: `${tipo} ${sequencia}`,
    nomeFantasia: tipo === "cliente" ? `Distribuidora ${sequencia}` : undefined,
    razaoSocial: tipo === "cliente" ? `Distribuidora ${sequencia} LTDA` : undefined,
    email: `${tipo}${sequencia}@alterados.local`,
    senha: "hash",
    tipo,
    statusCadastro: "aprovado",
    ...extra,
  });
};

const chamar = async (usuario, metodo, caminho, corpo, headers = {}) => {
  const token = jwt.sign({ id: String(usuario._id), tipo: usuario.tipo, tokenVersion: 0 }, process.env.JWT_SECRET);
  const resposta = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...headers },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
  });
  const texto = await resposta.text();
  return { status: resposta.status, body: texto ? JSON.parse(texto) : null };
};

async function cenario() {
  const admin = await criarUsuario("admin");
  const comercial = await criarUsuario("comercial");
  const logistica = await criarUsuario("logistica");
  const tabela = await TabelaPreco.create({ nome: `Tabela ${++sequencia}` });
  const cliente = await criarUsuario("cliente", { tabelaPrecoId: tabela._id });
  const produtos = await Produto.insertMany(["Shampoo Neutro 5L", "Condicionador 5L", "Perfume 1L"].map((nome) => ({
    nome, linha: "Profissional", categoria: "Banho", ativo: true,
  })));
  await PrecoProduto.insertMany(produtos.map((produto, index) => ({ produtoId: produto._id, tabelaPrecoId: tabela._id, valor: 10 + index })));
  const operador = await OperadorLogistica.create({ nome: "Operador Ana", pinHash: "hash", ativo: true, createdBy: admin._id, updatedBy: admin._id });
  const contexto = (pedidoId) => ({
    "X-Operador-Contexto": signOperatorContext({ operadorId: operador._id, pedidoId, usuarioId: logistica._id }),
  });
  return { admin, comercial, logistica, cliente, produtos, operador, contexto };
}

const criarPedidoCliente = async (s, quantidades) => {
  const resposta = await chamar(s.cliente, "POST", "/pedidos", {
    itens: quantidades.map(([indice, quantidade]) => ({ produtoId: String(s.produtos[indice]._id), quantidade })),
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.body));
  return resposta.body.pedido;
};

const versao = async (pedidoId) => Number((await Pedido.findById(pedidoId).lean()).__v || 0);

const editar = (s, usuario, pedidoId, quantidades, extra = {}) => versao(pedidoId).then((versaoPedido) => chamar(usuario, "PUT", `/pedidos/${pedidoId}`, {
  itens: quantidades.map(([indice, quantidade]) => ({ produtoId: String(s.produtos[indice]._id), quantidade })),
  versaoPedido,
  ...extra,
}));

const separar = async (s, pedidoId, separacoes, extra = {}) => chamar(s.logistica, "PATCH", `/logistica/pedidos/${pedidoId}`, {
  versaoPedido: await versao(pedidoId),
  separacaoItens: separacoes.map(([indice, quantidadeSeparada]) => ({ produtoId: String(s.produtos[indice]._id), quantidadeSeparada })),
  ...extra,
}, s.contexto(pedidoId));

const dashboard = async (s) => (await chamar(s.logistica, "GET", "/logistica/dashboard")).body.metricas.pedidosAlterados;
const listaAlterados = async (s) => (await chamar(s.logistica, "GET", "/logistica/pedidos?alterados=true")).body.pedidos;
const necessidade = async (s, params = "") => (await chamar(s.logistica, "GET", `/logistica/necessidade-producao?visao=produtos${params}`)).body;
const necessidadePedidos = async (s, params = "") => (await chamar(s.logistica, "GET", `/logistica/necessidade-producao?visao=pedidos${params}`)).body;

test("numeração concorrente gera números únicos e continua a sequência existente do dia", async () => {
  const s = await cenario();
  const prefixo = prefixoNumeroPedido();
  // Pedido emitido antes do contador existir (situação da implantação).
  await Pedido.create({
    numeroPedido: `${prefixo}0007`, clienteId: s.cliente._id, tabelaPrecoId: new mongoose.Types.ObjectId(),
    dia: 1, mes: 1, ano: 2026, itens: [{ produtoId: s.produtos[0]._id, nomeProduto: "x", quantidade: 1, valorUnitario: 1, subtotal: 1 }], valorTotal: 1,
  });
  const respostas = await Promise.all(Array.from({ length: 25 }, () => chamar(s.cliente, "POST", "/pedidos", {
    itens: [{ produtoId: String(s.produtos[0]._id), quantidade: 1 }],
  })));
  assert.deepEqual(respostas.map((r) => r.status), Array(25).fill(201));
  const numeros = respostas.map((r) => r.body.pedido.numeroPedido).sort();
  assert.equal(new Set(numeros).size, 25);
  assert.equal(numeros[0], `${prefixo}0008`);
  assert.equal(numeros.at(-1), `${prefixo}0032`);
  assert.equal((await ContadorPedido.findById(prefixo).lean()).seq, 32);
  assert.equal(await gerarNumeroPedido(), `${prefixo}0033`);
});

test("quantidades fracionadas, itens repetidos e totais com centavos são tratados na criação e edição", async () => {
  const s = await cenario();
  await PrecoProduto.updateOne({ produtoId: s.produtos[0]._id }, { valor: 0.1 });
  const fracionado = await chamar(s.cliente, "POST", "/pedidos", { itens: [{ produtoId: String(s.produtos[0]._id), quantidade: 2.5 }] });
  assert.equal(fracionado.status, 400);
  const pedido = await criarPedidoCliente(s, [[0, 3]]);
  assert.equal(pedido.valorTotal, 0.3);
  assert.equal(pedido.itens[0].subtotal, 0.3);
  const repetido = await editar(s, s.admin, pedido._id, [[0, 1], [0, 2]]);
  assert.equal(repetido.status, 400);
  const fracao = await editar(s, s.admin, pedido._id, [[0, 1.5]]);
  assert.equal(fracao.status, 400);
  await Produto.updateOne({ _id: s.produtos[1]._id }, { ativo: false });
  const inativo = await editar(s, s.admin, pedido._id, [[0, 3], [1, 2]]);
  assert.equal(inativo.status, 400);
  assert.match(inativo.body.message, /inativos ou sem preço/);
  const persistido = await Pedido.findById(pedido._id).lean();
  assert.equal(persistido.itens.length, 1);
});

test("pedido novo e alteração antes da aprovação não geram alerta; alterações depois geram e contam pedidos únicos", async () => {
  const s = await cenario();
  const pedido = await criarPedidoCliente(s, [[0, 10], [1, 5]]);
  assert.equal(await dashboard(s), 0);
  assert.equal((await editar(s, s.comercial, pedido._id, [[0, 12], [1, 5]])).status, 200);
  assert.equal((await Pedido.findById(pedido._id).lean()).alertaLogistica, undefined);
  assert.equal((await chamar(s.admin, "PATCH", `/pedidos/${pedido._id}/aprovar`)).status, 200);
  assert.equal(await dashboard(s), 0, "aprovação é mudança normal de status");

  // Somente preço: não altera o trabalho físico.
  await PrecoProduto.updateOne({ produtoId: s.produtos[0]._id }, { valor: 99 });
  assert.equal((await editar(s, s.admin, pedido._id, [[0, 12], [1, 5]])).status, 200);
  assert.equal(await dashboard(s), 0, "mudança de preço não gera alerta");

  assert.equal((await editar(s, s.comercial, pedido._id, [[0, 12], [1, 7]])).status, 200);
  assert.equal((await editar(s, s.admin, pedido._id, [[0, 12], [1, 7], [2, 4]])).status, 200);
  assert.equal(await dashboard(s), 1, "duas alterações no mesmo pedido contam uma vez");
  const lista = await listaAlterados(s);
  assert.deepEqual(lista.map((item) => item.numeroPedido), [pedido.numeroPedido]);
  assert.equal(lista[0].alteracaoLogisticaPendente, true);
  assert.equal(lista[0].alertaLogistica.alteracoesPendentes, 2);

  const persistido = await Pedido.findById(pedido._id).select("+historicoAlteracoes").lean();
  assert.equal(persistido.alertaLogistica.revisao, 2);
  assert.deepEqual(persistido.historicoAlteracoes.map((entrada) => entrada.revisaoLogistica), [undefined, undefined, 1, 2]);

  // Observação impressa na separação também é relevante.
  const outro = await criarPedidoCliente(s, [[0, 1]]);
  await chamar(s.admin, "PATCH", `/pedidos/${outro._id}/aprovar`);
  assert.equal((await editar(s, s.admin, outro._id, [[0, 1]], { observacao: "Entregar pela doca 2" })).status, 200);
  assert.equal(await dashboard(s), 2);

  // Nova sessão: o alerta é persistido no backend.
  const novaSessao = await chamar(s.logistica, "GET", "/logistica/dashboard");
  assert.equal(novaSessao.body.metricas.pedidosAlterados, 2);
  // Pedido não alterado não aparece no filtro.
  const intocado = await criarPedidoCliente(s, [[2, 3]]);
  await chamar(s.admin, "PATCH", `/pedidos/${intocado._id}/aprovar`);
  assert.ok(!(await listaAlterados(s)).some((item) => item.numeroPedido === intocado.numeroPedido));
});

test("ciência registra autor, encerra a pendência, reabre com nova alteração e não apaga alteração concorrente", async () => {
  const s = await cenario();
  const pedido = await criarPedidoCliente(s, [[0, 10]]);
  await chamar(s.admin, "PATCH", `/pedidos/${pedido._id}/aprovar`);
  await editar(s, s.admin, pedido._id, [[0, 8]]);

  const detalhe = await chamar(s.logistica, "GET", `/logistica/pedidos/${pedido._id}`, null, s.contexto(pedido._id));
  assert.equal(detalhe.body.pedido.alteracaoLogisticaPendente, true);
  assert.equal(detalhe.body.pedido.alteracoesNaoConferidas.length, 1);
  assert.equal(detalhe.body.pedido.alteracoesNaoConferidas[0].itens[0].quantidadeNova, 8);
  assert.equal(detalhe.body.pedido.alteracoesNaoConferidas[0].itens[0].valorUnitarioNovo, undefined, "Logística não recebe preços");
  // Abrir o pedido não encerra o alerta.
  assert.equal(await dashboard(s), 1);

  // Perfis sem acesso logístico não confirmam por chamada direta.
  for (const perfil of [s.comercial, s.cliente]) {
    const negado = await chamar(perfil, "POST", `/logistica/pedidos/${pedido._id}/alteracoes/ciencia`, { revisao: 1 });
    assert.equal(negado.status, 403, perfil.tipo);
  }
  // Logística sem operador identificado também não confirma.
  assert.equal((await chamar(s.logistica, "POST", `/logistica/pedidos/${pedido._id}/alteracoes/ciencia`, { revisao: 1 })).status, 428);

  // Nova alteração entre a visualização (revisão 1) e a confirmação: nada é perdido.
  await editar(s, s.comercial, pedido._id, [[0, 6]]);
  const atrasada = await chamar(s.logistica, "POST", `/logistica/pedidos/${pedido._id}/alteracoes/ciencia`, { revisao: 1 }, s.contexto(pedido._id));
  assert.equal(atrasada.status, 409);
  assert.equal(atrasada.body.pedido.alertaLogistica.revisao, 2);
  assert.equal(await dashboard(s), 1);

  const ok = await chamar(s.logistica, "POST", `/logistica/pedidos/${pedido._id}/alteracoes/ciencia`, { revisao: 2 }, s.contexto(pedido._id));
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.pedido.alteracaoLogisticaPendente, false);
  assert.equal(ok.body.pedido.alertaLogistica.conferidoPor.operadorNome, "Operador Ana");
  assert.equal(await dashboard(s), 0);
  assert.equal((await listaAlterados(s)).length, 0);
  assert.ok(ok.body.pedido.historicoPedido.some((evento) => evento.tipo === "alteracao_conferida_logistica"));

  // Repetição é idempotente e não duplica histórico.
  const repetida = await chamar(s.admin, "POST", `/logistica/pedidos/${pedido._id}/alteracoes/ciencia`, { revisao: 2 });
  assert.equal(repetida.status, 200);
  const persistido = await Pedido.findById(pedido._id).select("+historicoCienciasLogistica").lean();
  assert.equal(persistido.historicoCienciasLogistica.length, 1);
  assert.equal(persistido.historicoCienciasLogistica[0].alteracoesConferidas, 2);

  // Ciência invalida edições abertas com versão anterior (sem estado contraditório).
  assert.equal((await editar(s, s.admin, pedido._id, [[0, 5]])).status, 200);
  assert.equal(await dashboard(s), 1, "nova alteração reabre a pendência");

  // Confirmações simultâneas: uma grava, a outra recebe a resposta idempotente.
  const simultaneas = await Promise.all([
    chamar(s.admin, "POST", `/logistica/pedidos/${pedido._id}/alteracoes/ciencia`, { revisao: 3 }),
    chamar(s.logistica, "POST", `/logistica/pedidos/${pedido._id}/alteracoes/ciencia`, { revisao: 3 }, s.contexto(pedido._id)),
  ]);
  assert.deepEqual(simultaneas.map((r) => r.status), [200, 200]);
  assert.equal((await Pedido.findById(pedido._id).select("+historicoCienciasLogistica").lean()).historicoCienciasLogistica.length, 2);
});

test("integração: separação parcial, alteração comercial, necessidade, ciência e continuidade do fluxo", async () => {
  const s = await cenario();
  const a = await criarPedidoCliente(s, [[0, 10], [1, 4]]);
  const b = await criarPedidoCliente(s, [[0, 6]]);
  const aprovadoSemSeparacao = await criarPedidoCliente(s, [[0, 50]]);
  for (const pedido of [a, b, aprovadoSemSeparacao]) await chamar(s.admin, "PATCH", `/pedidos/${pedido._id}/aprovar`);
  for (const pedido of [a, b]) {
    const inicio = await chamar(s.logistica, "PATCH", `/logistica/pedidos/${pedido._id}`, { versaoPedido: await versao(pedido._id), status: "separando" }, s.contexto(pedido._id));
    assert.equal(inicio.status, 200, JSON.stringify(inicio.body));
  }
  assert.equal((await separar(s, a._id, [[0, 7], [1, 4]])).status, 200);
  assert.equal((await separar(s, b._id, [[0, 2]])).status, 200);

  let produtos = await necessidade(s);
  assert.deepEqual(produtos.resumo, { quantidadeFaltante: 7, quantidadePedidos: 2, quantidadeProdutos: 1 });
  assert.equal(produtos.registros[0].nomeProduto, "Shampoo Neutro 5L");
  assert.equal(produtos.registros[0].quantidadeFaltante, 7);
  assert.deepEqual(
    produtos.registros[0].pedidos.map((p) => [p.numeroPedido, p.quantidadeFaltante]),
    [[b.numeroPedido, 4], [a.numeroPedido, 3]],
    "pedidos afetados, sem contar aprovado sem separação"
  );

  // Comercial altera o pedido em separação: aumenta, inclui e reduz.
  assert.equal((await editar(s, s.comercial, a._id, [[0, 12], [1, 4], [2, 3]])).status, 200);
  let persistido = await Pedido.findById(a._id).lean();
  assert.deepEqual(persistido.itens.map((item) => [item.nomeProduto, item.quantidade, item.quantidadeSeparada, item.situacaoSeparacao]), [
    ["Shampoo Neutro 5L", 12, 7, "parcial"],
    ["Condicionador 5L", 4, 4, "completo"],
    ["Perfume 1L", 3, 0, "pendente"],
  ], "conferido preservado e item novo começa em zero");
  assert.equal(await dashboard(s), 1);
  assert.deepEqual((await listaAlterados(s)).map((p) => p.numeroPedido), [a.numeroPedido]);

  produtos = await necessidade(s);
  const pedidos = await necessidadePedidos(s);
  assert.equal(produtos.resumo.quantidadeFaltante, 12);
  assert.deepEqual(produtos.resumo, pedidos.resumo, "as duas visões usam a mesma regra");
  const somaProdutos = produtos.registros.reduce((total, p) => total + p.quantidadeFaltante, 0);
  const somaPedidos = pedidos.registros.reduce((total, p) => total + p.quantidadeFaltante, 0);
  assert.equal(somaProdutos, somaPedidos);
  const pedidoA = pedidos.registros.find((p) => p.numeroPedido === a.numeroPedido);
  assert.equal(pedidoA.alteracaoPendente, true);
  assert.equal(pedidoA.quantidadeProdutos, 2);
  assert.deepEqual(pedidoA.itens.map((item) => [item.nomeProduto, item.quantidadeFaltante]), [["Shampoo Neutro 5L", 5], ["Perfume 1L", 3]]);

  // Equivalência com o cálculo anterior (formato legado).
  const legado = (await chamar(s.logistica, "GET", "/logistica/necessidade-producao")).body;
  const referencia = calcularNecessidadeProducao(await Pedido.find({ status: "separando" }).select("+historicoStatus").lean());
  assert.deepEqual(legado.resumo, referencia.resumo);
  assert.deepEqual(legado.resumo, produtos.resumo);

  // Redução abaixo do separado: excedente bloqueia conclusão até correção.
  assert.equal((await editar(s, s.comercial, a._id, [[0, 5], [1, 4], [2, 3]])).status, 200);
  persistido = await Pedido.findById(a._id).lean();
  assert.equal(persistido.itens[0].situacaoSeparacao, "excedente");
  const bloqueio = await separar(s, a._id, [[1, 4], [2, 3]], { status: "separado" });
  assert.equal(bloqueio.status, 409, "separação não parece concluída com excedente pendente");
  assert.equal((await necessidade(s, "&busca=shampoo")).registros[0].pedidos.length, 1, "excedente não gera falta");

  // Remoção de produto.
  assert.equal((await editar(s, s.comercial, a._id, [[0, 5], [1, 4]])).status, 200);
  assert.equal((await necessidade(s, "&busca=perfume")).registros.length, 0);

  // Ciência e continuidade.
  const revisao = (await Pedido.findById(a._id).lean()).alertaLogistica.revisao;
  assert.equal(revisao, 3);
  assert.equal((await chamar(s.logistica, "POST", `/logistica/pedidos/${a._id}/alteracoes/ciencia`, { revisao }, s.contexto(a._id))).status, 200);
  assert.equal(await dashboard(s), 0);
  const conclusao = await separar(s, a._id, [[0, 5], [1, 4]], { status: "separado" });
  assert.equal(conclusao.status, 200, JSON.stringify(conclusao.body));
  assert.equal(conclusao.body.pedido.status, "separado");
  assert.equal(conclusao.body.pedido.conferencia.status, "pendente", "ciência não substitui a conferência");
  produtos = await necessidade(s);
  assert.deepEqual(produtos.resumo, { quantidadeFaltante: 4, quantidadePedidos: 1, quantidadeProdutos: 1 });
});

test("necessidade: busca, ordenação, paginação e validação de parâmetros", async () => {
  const s = await cenario();
  for (let i = 0; i < 3; i += 1) {
    const pedido = await criarPedidoCliente(s, [[0, 2 + i], [1, 1]]);
    await chamar(s.admin, "PATCH", `/pedidos/${pedido._id}/aprovar`);
    await chamar(s.logistica, "PATCH", `/logistica/pedidos/${pedido._id}`, { versaoPedido: await versao(pedido._id), status: "separando" }, s.contexto(pedido._id));
  }
  const pagina1 = await necessidadePedidos(s, "&limite=2&ordenar=antigos");
  assert.equal(pagina1.paginacao.totalItens, 3);
  assert.equal(pagina1.paginacao.totalPaginas, 2);
  assert.equal(pagina1.registros.length, 2);
  const pagina2 = await necessidadePedidos(s, "&limite=2&pagina=2&ordenar=antigos");
  assert.equal(pagina2.registros.length, 1);
  assert.ok(pagina1.registros[0].criadoEm <= pagina1.registros[1].criadoEm);
  const porNome = await necessidade(s, "&ordenar=nome");
  assert.deepEqual(porNome.registros.map((p) => p.nomeProduto), ["Condicionador 5L", "Shampoo Neutro 5L"]);
  assert.equal(porNome.registros[0].linha, "Profissional");
  const busca = await necessidadePedidos(s, `&busca=${encodeURIComponent(pagina2.registros[0].numeroPedido)}`);
  assert.equal(busca.registros.length, 1);
  for (const invalido of ["&ordenar=xyz", "&limite=500", "&pagina=0"]) {
    assert.equal((await chamar(s.logistica, "GET", `/logistica/necessidade-producao?visao=pedidos${invalido}`)).status, 400, invalido);
  }
  assert.equal((await chamar(s.comercial, "GET", "/logistica/necessidade-producao?visao=produtos")).status, 403);
});
