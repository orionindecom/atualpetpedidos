import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

// Retenção e descarte: prazos vazios por padrão, simulação, bloqueios legais,
// execução protegida por ambiente + validação jurídica, e anonimização.

Object.assign(process.env, {
  NODE_ENV: "test",
  JWT_SECRET: "segredo-de-teste-retencao-descarte-000001",
  EMAIL_ENABLED: "false",
  SENHA_VERIFICAR_VAZAMENTO: "false",
});

const { createApp } = await import("../src/app.js");
const { default: Usuario } = await import("../src/models/Usuario.js");
const { default: Pedido } = await import("../src/models/Pedido.js");
const { EventoSeguranca, ContadorUso } = await import("../src/models/seguranca.js");
const { ConfiguracaoRetencao, BloqueioRetencao, SolicitacaoTitular } = await import("../src/models/privacidade.js");
const { gerarHashSenha } = await import("../src/utils/senhaHash.js");

let replSet;
let server;
let base;
let ip = 1;
const SENHA = "frase do administrador de teste";
const DIA = 24 * 60 * 60 * 1000;

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: "retencao" });
  await Usuario.syncIndexes();
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  server?.close();
  await mongoose.disconnect();
  await replSet?.stop();
});
beforeEach(async () => {
  delete process.env.RETENCAO_EXECUCAO_HABILITADA;
  await Promise.all([Usuario.deleteMany({}), Pedido.collection.deleteMany({}), EventoSeguranca.collection.deleteMany({}), ContadorUso.deleteMany({}), ConfiguracaoRetencao.deleteMany({}), BloqueioRetencao.deleteMany({}), SolicitacaoTitular.deleteMany({})]);
});

const http = async (metodo, caminho, { token, body } = {}) => {
  const resposta = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.7.0.${(ip++ % 250) + 1}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: resposta.status, body: await resposta.json().catch(() => null) };
};

const admin = async () => {
  const usuario = await Usuario.create({ nomeResponsavel: "Admin Retenção", email: "admin.retencao@teste.local", senha: await gerarHashSenha(SENHA, 4), tipo: "admin", ativo: true });
  const login = await http("POST", "/auth/login", { body: { email: usuario.email, senha: SENHA } });
  return { usuario, token: login.body.token };
};

const reprovado = async (diasAtras, extra = {}) => {
  const usuario = await Usuario.create({
    nomeResponsavel: "Fulano Reprovado", email: `rep${crypto.randomBytes(3).toString("hex")}@teste.local`, senha: "x", tipo: "groomer",
    statusCadastro: "reprovado", ativo: true, whatsapp: "21999990000", instagram: "@fulano", cnpj: String(Math.floor(1e10 + Math.random() * 8.9e10)), ...extra,
  });
  await Usuario.collection.updateOne({ _id: usuario._id }, { $set: { updatedAt: new Date(Date.now() - diasAtras * DIA) } });
  return usuario;
};

test("prazos começam vazios: nada é elegível e a simulação recusa", async () => {
  const { token } = await admin();
  await reprovado(5000);
  const relatorio = await http("GET", "/admin/privacidade/retencao", { token });
  assert.equal(relatorio.status, 200);
  assert.equal(relatorio.body.execucaoHabilitada, false);
  assert.ok(relatorio.body.categorias.every((c) => c.prazoDias === null && c.elegiveis === null));
  assert.ok(relatorio.body.automaticas.length >= 5);
  const simular = await http("POST", "/admin/privacidade/retencao/cadastros_reprovados/simular", { token });
  assert.equal(simular.status, 409);
  assert.equal(simular.body.code, "PRAZO_NAO_DEFINIDO");
});

test("definir prazo exige reautenticação; simulação conta só os elegíveis e não altera dados", async () => {
  const { token } = await admin();
  const antigo = await reprovado(400);
  await reprovado(10);
  const comPedido = await reprovado(400);
  await Pedido.collection.insertOne({ clienteId: comPedido._id, status: "entregue", createdAt: new Date() });
  assert.equal((await http("PUT", "/admin/privacidade/retencao/cadastros_reprovados", { token, body: { prazoDias: 365, senha: "errada" } })).status, 403);
  const definir = await http("PUT", "/admin/privacidade/retencao/cadastros_reprovados", { token, body: { prazoDias: 365, validadoJuridicamente: false, senha: SENHA } });
  assert.equal(definir.status, 200);
  const simulacao = await http("POST", "/admin/privacidade/retencao/cadastros_reprovados/simular", { token });
  assert.equal(simulacao.status, 200);
  assert.equal(simulacao.body.dryRun, true);
  assert.equal(simulacao.body.elegiveis, 1);
  assert.equal((await Usuario.findById(antigo._id).lean()).nomeResponsavel, "Fulano Reprovado");
  const evento = await EventoSeguranca.findOne({ tipo: "retencao_simulada" }).lean();
  assert.equal(JSON.stringify(evento).includes("Fulano"), false);
});

test("execução real: bloqueada sem variável de ambiente e sem validação jurídica", async () => {
  const { token } = await admin();
  await reprovado(400);
  await http("PUT", "/admin/privacidade/retencao/cadastros_reprovados", { token, body: { prazoDias: 365, senha: SENHA } });
  const corpo = { confirmacao: "DESCARTAR", senha: SENHA };
  assert.equal((await http("POST", "/admin/privacidade/retencao/cadastros_reprovados/executar", { token, body: corpo })).body.code, "EXECUCAO_DESABILITADA");
  process.env.RETENCAO_EXECUCAO_HABILITADA = "true";
  assert.equal((await http("POST", "/admin/privacidade/retencao/cadastros_reprovados/executar", { token, body: corpo })).body.code, "SEM_VALIDACAO_JURIDICA");
  assert.equal((await http("POST", "/admin/privacidade/retencao/cadastros_reprovados/executar", { token, body: { ...corpo, confirmacao: "sim" } })).status, 400);
});

test("execução real anonimiza, respeita bloqueio legal e registra auditoria sem dados pessoais", async () => {
  const { token } = await admin();
  const alvo = await reprovado(400);
  const protegido = await reprovado(400);
  await http("PUT", "/admin/privacidade/retencao/cadastros_reprovados", { token, body: { prazoDias: 365, validadoJuridicamente: true, senha: SENHA } });
  const bloqueio = await http("POST", "/admin/privacidade/retencao/cadastros_reprovados/bloqueios", { token, body: { documentoId: String(protegido._id), motivo: "Processo judicial em andamento (teste)." } });
  assert.equal(bloqueio.status, 201);
  process.env.RETENCAO_EXECUCAO_HABILITADA = "true";
  const execucao = await http("POST", "/admin/privacidade/retencao/cadastros_reprovados/executar", { token, body: { confirmacao: "DESCARTAR", senha: SENHA } });
  assert.equal(execucao.status, 200, JSON.stringify(execucao.body));
  assert.equal(execucao.body.processados, 1);
  const anonimizado = await Usuario.findById(alvo._id).lean();
  assert.match(anonimizado.email, /@anonimizado\.invalid$/);
  assert.equal(anonimizado.whatsapp, undefined);
  assert.equal(anonimizado.instagram, undefined);
  assert.equal(anonimizado.cnpj, undefined); // CPF de pessoa física removido
  assert.ok(anonimizado.anonimizadoEm);
  assert.equal((await Usuario.findById(protegido._id).lean()).nomeResponsavel, "Fulano Reprovado");
  const evento = await EventoSeguranca.findOne({ tipo: "retencao_executada" }).lean();
  assert.equal(evento.detalhes.processados, 1);
  assert.equal(JSON.stringify(evento).includes("Fulano"), false);
});

test("solicitações encerradas: anonimiza o titular e mantém protocolo e datas", async () => {
  const { token } = await admin();
  const solicitacao = await SolicitacaoTitular.create({
    protocolo: "LGPD-2025-000001", origem: "canal_publico", solicitante: { nome: "Maria Teste", email: "maria@teste.local" }, identidadeVerificada: "email_confirmado",
    categoria: "acesso", descricao: "Pedido antigo de teste.", status: "concluida", prazoTipo: "legal", resposta: "Respondido.", encerradaEm: new Date(Date.now() - 800 * DIA),
    historico: [{ autorTipo: "admin", acao: "mudanca_status", nota: "Nota interna" }],
  });
  await http("PUT", "/admin/privacidade/retencao/solicitacoes_encerradas", { token, body: { prazoDias: 730, validadoJuridicamente: true, senha: SENHA } });
  process.env.RETENCAO_EXECUCAO_HABILITADA = "true";
  const execucao = await http("POST", "/admin/privacidade/retencao/solicitacoes_encerradas/executar", { token, body: { confirmacao: "DESCARTAR", senha: SENHA } });
  assert.equal(execucao.body.processados, 1);
  const depois = await SolicitacaoTitular.findById(solicitacao._id).lean();
  assert.equal(depois.protocolo, "LGPD-2025-000001");
  assert.equal(depois.solicitante.nome, "Titular anonimizado");
  assert.equal(depois.historico[0].nota, null);
  assert.ok(depois.encerradaEm);
});

test("Natal Premiado 2026: nenhum registro é elegível antes do sorteio, qualquer que seja o prazo", async () => {
  const { token } = await admin();
  await http("PUT", "/admin/privacidade/retencao/natal_2026_participantes", { token, body: { prazoDias: 1, senha: SENHA } });
  const simulacao = await http("POST", "/admin/privacidade/retencao/natal_2026_participantes/simular", { token });
  assert.equal(simulacao.status, 200);
  assert.equal(simulacao.body.elegiveis, 0);
});

test("perfis sem a permissão de privacidade não acessam a retenção", async () => {
  await Usuario.create({ nomeResponsavel: "Vendedor", email: "vend.retencao@teste.local", senha: await gerarHashSenha(SENHA, 4), tipo: "vendedor", ativo: true });
  const login = await http("POST", "/auth/login", { body: { email: "vend.retencao@teste.local", senha: SENHA } });
  assert.equal((await http("GET", "/admin/privacidade/retencao", { token: login.body.token })).status, 403);
});
