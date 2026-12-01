import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

// Auditoria complementar: política de senha e hash sem truncamento, revogação
// após mudanças administrativas, aceite concorrente, recusa, fabricação de
// aceite, operadores logísticos e escalonamento de privilégios.

Object.assign(process.env, {
  NODE_ENV: "test",
  JWT_SECRET: "segredo-de-teste-auditoria-autenticacao-0001",
  EMAIL_ENABLED: "false",
  APP_PUBLIC_URL: "https://central.teste.local",
  MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64"),
  SENHA_VERIFICAR_VAZAMENTO: "false",
});

const { createApp } = await import("../src/app.js");
const { default: Usuario } = await import("../src/models/Usuario.js");
const { ContadorUso, Sessao } = await import("../src/models/seguranca.js");
const { DocumentoLegal, AceiteDocumento, ConfiguracaoPrivacidade, SolicitacaoTitular } = await import("../src/models/privacidade.js");
const { limparCacheRequisitos } = await import("../src/services/documentoLegalService.js");
const { validarSenhaLocal, senhaVazada } = await import("../src/services/senhaPolicyService.js");
const { gerarHashSenha, conferirSenha, PREFIXO_PRE_HASH } = await import("../src/utils/senhaHash.js");

let replSet;
let server;
let base;
let ip = 1;

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: "auditoria-auth" });
  await Promise.all([Usuario, Sessao, ContadorUso, DocumentoLegal, AceiteDocumento, SolicitacaoTitular].map((m) => m.syncIndexes()));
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
  limparCacheRequisitos();
  await Promise.all([Usuario.deleteMany({}), Sessao.deleteMany({}), ContadorUso.deleteMany({}), DocumentoLegal.collection.deleteMany({}), AceiteDocumento.collection.deleteMany({}), ConfiguracaoPrivacidade.deleteMany({}), SolicitacaoTitular.deleteMany({})]);
});

const http = async (metodo, caminho, { token, body } = {}) => {
  const resposta = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.9.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const texto = await resposta.text();
  let corpo;
  try { corpo = JSON.parse(texto); } catch { corpo = texto; }
  return { status: resposta.status, body: corpo };
};

const SENHA = "uma frase longa para auditoria";
const criar = async (extra = {}) => Usuario.create({
  nomeResponsavel: "Pessoa Auditoria",
  email: `aud${crypto.randomBytes(4).toString("hex")}@teste.local`,
  senha: await gerarHashSenha(SENHA, 4),
  tipo: "cliente",
  statusCadastro: "aprovado",
  ativo: true,
  ...extra,
});
const entrar = async (usuario, senha = SENHA) => {
  const resposta = await http("POST", "/auth/login", { body: { email: usuario.email, senha } });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.body));
  return resposta.body.token;
};

// ===========================================================================
// Política de senha (NIST SP 800-63B-4)
test("senha: mínimo de 15, frases com espaços e Unicode, máximo de 128, sem composição obrigatória", () => {
  assert.equal(validarSenhaLocal("catorze letras").valida, false); // 14
  assert.equal(validarSenhaLocal("quinze letras a").valida, true); // 15, só minúsculas e espaços
  assert.equal(validarSenhaLocal("café com pão de queijo 🧀").valida, true);
  assert.equal(validarSenhaLocal("a".repeat(5) + "b".repeat(5) + "c".repeat(130)).valida, false);
  assert.equal(validarSenhaLocal("x".repeat(600)).valida, false);
  assert.equal(validarSenhaLocal("🧀".repeat(300)).valida, false); // > 1024 bytes
  assert.equal(validarSenhaLocal("123456789012345").valida, false);
  assert.equal(validarSenhaLocal("senhasenhasenhasenha").valida, false);
  assert.equal(validarSenhaLocal("abcabcabcabcabcabc").valida, false);
  assert.equal(validarSenhaLocal("joaosilvajoaosilva", { email: "joaosilva@x.com" }).valida, false);
});

test("senha vazada: consulta por k-anonimato envia só 5 caracteres do hash", async () => {
  const senha = "frase vazada de teste longa";
  const hash = crypto.createHash("sha1").update(senha).digest("hex").toUpperCase();
  let urlConsultada = "";
  const fetchImpl = async (url) => {
    urlConsultada = url;
    return { ok: true, text: async () => `00000000000000000000000000000000000:1\n${hash.slice(5)}:42\n` };
  };
  assert.equal(await senhaVazada(senha, { fetchImpl }), true);
  assert.ok(urlConsultada.endsWith(`/range/${hash.slice(0, 5)}`));
  assert.equal(urlConsultada.includes(hash.slice(5)), false);
  assert.equal(await senhaVazada(senha, { fetchImpl: async () => { throw new Error("rede"); } }), false);
});

test("hash: sem truncamento após 72 bytes e compatível com hashes antigos", async () => {
  const prefixoComum = "x".repeat(72);
  const hashLongo = await gerarHashSenha(`${prefixoComum} final A`, 4);
  assert.ok(hashLongo.startsWith(PREFIXO_PRE_HASH));
  assert.equal(await conferirSenha(`${prefixoComum} final A`, hashLongo), true);
  assert.equal(await conferirSenha(`${prefixoComum} final B`, hashLongo), false);
  const hashCurto = await gerarHashSenha("frase curta de 30 caracteres!", 4);
  assert.ok(hashCurto.startsWith("$2"));
  // Hash antigo (bcrypt direto) continua funcionando.
  const legado = await bcrypt.hash("Senha123", 4);
  assert.equal(await conferirSenha("Senha123", legado), true);
  assert.equal(await conferirSenha("x".repeat(2000), legado), false);
});

test("senhas antigas continuam válidas; hash antigo truncado é regravado sem truncamento no login", async () => {
  const curta = await criar({ senha: await bcrypt.hash("Senha123", 4) });
  assert.equal((await http("POST", "/auth/login", { body: { email: curta.email, senha: "Senha123" } })).status, 200);
  const longa = `${"y".repeat(72)}-sufixo-real`;
  const antiga = await criar({ senha: await bcrypt.hash(longa, 4) });
  assert.equal((await http("POST", "/auth/login", { body: { email: antiga.email, senha: longa } })).status, 200);
  const atualizado = await Usuario.findById(antiga._id).lean();
  assert.ok(atualizado.senha.startsWith(PREFIXO_PRE_HASH));
  // Após a regravação, o sufixo passa a valer.
  assert.equal((await http("POST", "/auth/login", { body: { email: antiga.email, senha: `${"y".repeat(72)}-outro-sufixo` } })).status, 401);
  assert.equal((await http("POST", "/auth/login", { body: { email: antiga.email, senha: longa } })).status, 200);
});

test("cadastro aplica a mesma política (mínimo de 15)", async () => {
  const base = {
    nomeResponsavel: "Distribuidor Auditoria", email: "dist.auditoria@teste.local", razaoSocial: "Auditoria LTDA", nomeFantasia: "Auditoria",
    cnpj: "11.222.333/0001-81", telefone: "(21) 99876-5432", whatsapp: "(21) 99876-5432",
  };
  const curta = await http("POST", "/auth/cadastro", { body: { ...base, senha: "Senha1234!", confirmarSenha: "Senha1234!" } });
  assert.equal(curta.status, 400);
  assert.match(curta.body.errors.senha, /15/);
  const ok = await http("POST", "/auth/cadastro", { body: { ...base, senha: "frase longa do distribuidor", confirmarSenha: "frase longa do distribuidor" } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
});

// ===========================================================================
// Revogação
test("revogação: alteração de permissões, perfil e desativação pelo admin invalidam o token", async () => {
  const admin = await criar({ tipo: "admin" });
  const tAdmin = await entrar(admin);
  const vendedor = await criar({ tipo: "vendedor" });
  const tVend = await entrar(vendedor);
  assert.equal((await http("GET", "/auth/me", { token: tVend })).status, 200);
  const editar = await http("PATCH", `/usuarios/${vendedor._id}`, { token: tAdmin, body: { nomeResponsavel: "Vendedor", email: vendedor.email, tipo: "vendedor", ativo: true, permissoes: { treinamentos: true } } });
  assert.equal(editar.status, 200, JSON.stringify(editar.body));
  assert.equal((await http("GET", "/auth/me", { token: tVend })).status, 401);
  const tVend2 = await entrar(vendedor);
  await http("PATCH", `/usuarios/${vendedor._id}`, { token: tAdmin, body: { nomeResponsavel: "Vendedor", email: vendedor.email, tipo: "vendedor", ativo: false, permissoes: {} } });
  assert.notEqual((await http("GET", "/auth/me", { token: tVend2 })).status, 200);
  assert.equal((await http("POST", "/auth/login", { body: { email: vendedor.email, senha: SENHA } })).status, 403);
});

test("revogação: suspensão direta no banco bloqueia sessões já abertas", async () => {
  const usuario = await criar();
  const token = await entrar(usuario);
  await Usuario.updateOne({ _id: usuario._id }, { $set: { statusCadastro: "reprovado" } });
  assert.equal((await http("GET", "/conta/perfil", { token })).status, 403);
});

test("escalonamento de privilégios: perfis comuns não acessam rotas administrativas novas", async () => {
  const vendedor = await criar({ tipo: "vendedor" });
  const tVend = await entrar(vendedor);
  for (const rota of ["/admin/privacidade/resumo", "/admin/privacidade/usuarios?busca=abc", "/admin/privacidade/solicitacoes", "/usuarios"]) {
    assert.equal((await http("GET", rota, { token: tVend })).status, 403, rota);
  }
  const gestor = await criar({ tipo: "comercial", permissoes: { privacidade: true } });
  const tGestor = await entrar(gestor);
  assert.equal((await http("GET", "/admin/privacidade/resumo", { token: tGestor })).status, 200);
  assert.equal((await http("GET", "/admin/privacidade/usuarios?busca=abc", { token: tGestor })).status, 403);
  // O próprio usuário não consegue se conceder permissões.
  assert.equal((await http("PATCH", "/conta/perfil", { token: tVend, body: { permissoes: { privacidade: true } } })).status, 400);
});

test("2FA administrativo: conta privilegiada exige administrador com 2FA ativo", async () => {
  const adminSem2fa = await criar({ tipo: "admin" });
  const tAdmin = await entrar(adminSem2fa);
  const alvo = await criar({ tipo: "comercial", mfa: { ativo: true } });
  const resposta = await http("POST", `/admin/privacidade/usuarios/${alvo._id}/2fa/redefinir`, {
    token: tAdmin,
    body: { senha: SENHA, metodo: "presencial", confirmacao: "REDEFINIR 2FA", motivo: "Pedido presencial do titular com documento conferido." },
  });
  assert.equal(resposta.status, 403);
  assert.equal(resposta.body.code, "MFA_ATOR_EXIGIDO");
});

// ===========================================================================
// Aceite obrigatório
const publicar = async () => {
  const docs = {};
  for (const tipo of ["termos_uso", "politica_privacidade"]) {
    const doc = await DocumentoLegal.create({ tipo, versao: "1.0", titulo: tipo, conteudo: "Texto fictício." });
    await DocumentoLegal.updateOne({ _id: doc._id }, { $set: { status: "publicado", ordem: 1, hashConteudo: "h".repeat(64), publicadoEm: new Date(), vigenciaEm: new Date(Date.now() - 1000), exigeNovoAceite: true } });
    docs[tipo] = String(doc._id);
  }
  return docs;
};
const ativar = async (perfis) => {
  await ConfiguracaoPrivacidade.create({ _id: "privacidade", aceiteObrigatorio: true, perfisExigidos: perfis });
  limparCacheRequisitos();
};
const manifestacoes = (docs) => Object.entries(docs).map(([tipo, documentoId]) => ({ tipo, documentoId, confirmado: true }));

test("aceite: envios simultâneos geram um único registro por documento", async () => {
  const docs = await publicar();
  await ativar(["cliente"]);
  const usuario = await criar();
  const token = await entrar(usuario);
  const respostas = await Promise.all(Array.from({ length: 5 }, () => http("POST", "/conta/aceites", { token, body: { manifestacoes: manifestacoes(docs) } })));
  assert.ok(respostas.every((r) => r.status === 201));
  assert.equal(await AceiteDocumento.countDocuments({ usuarioId: usuario._id }), 2);
});

test("aceite: recusa mantém bloqueio, mas permite sair e usar o canal LGPD", async () => {
  await publicar();
  await ativar(["cliente"]);
  const usuario = await criar();
  const token = await entrar(usuario);
  assert.equal((await http("GET", "/conta/sessoes", { token })).status, 403);
  const lgpd = await http("POST", "/conta/privacidade/solicitacoes", { token, body: { categoria: "acesso", descricao: "Quero acesso aos meus dados antes de aceitar." } });
  assert.equal(lgpd.status, 201);
  assert.equal((await http("GET", "/conta/privacidade/exportacao", { token })).status, 200);
  assert.equal((await http("POST", "/auth/logout", { token })).status, 204);
});

test("aceite: administrador não fabrica aceite em nome de outro usuário", async () => {
  const docs = await publicar();
  const admin = await criar({ tipo: "admin" });
  const tAdmin = await entrar(admin);
  const outro = await criar();
  const resposta = await http("POST", "/conta/aceites", { token: tAdmin, body: { usuarioId: String(outro._id), manifestacoes: manifestacoes(docs) } });
  assert.equal(resposta.status, 201);
  assert.equal(await AceiteDocumento.countDocuments({ usuarioId: outro._id }), 0);
  assert.equal(await AceiteDocumento.countDocuments({ usuarioId: admin._id }), 2);
});

test("aceite: documento antigo não pode ser aceito depois de uma nova versão", async () => {
  const docs = await publicar();
  await ativar(["cliente"]);
  const novo = await DocumentoLegal.create({ tipo: "termos_uso", versao: "2.0", titulo: "Termos", conteudo: "Nova versão fictícia." });
  await DocumentoLegal.updateOne({ _id: novo._id }, { $set: { status: "publicado", ordem: 2, hashConteudo: "i".repeat(64), publicadoEm: new Date(), vigenciaEm: new Date(), exigeNovoAceite: true } });
  limparCacheRequisitos();
  const usuario = await criar();
  const token = await entrar(usuario);
  const antigo = await http("POST", "/conta/aceites", { token, body: { manifestacoes: [{ tipo: "termos_uso", documentoId: docs.termos_uso, confirmado: true }] } });
  assert.equal(antigo.status, 409);
  assert.equal(antigo.body.code, "DOCUMENTO_DESATUALIZADO");
});

test("aceite: conta compartilhada da Logística (operadores por PIN) segue a configuração de perfis", async () => {
  await publicar();
  await ativar(["cliente"]);
  const logistica = await criar({ tipo: "logistica" });
  const token = await entrar(logistica);
  // Logística fora dos perfis exigidos: operação por PIN segue normalmente.
  assert.equal((await http("GET", "/logistica/operadores", { token })).status, 200);
  await ConfiguracaoPrivacidade.updateOne({ _id: "privacidade" }, { $set: { perfisExigidos: ["cliente", "logistica"] } });
  limparCacheRequisitos();
  const bloqueado = await http("GET", "/logistica/operadores", { token });
  assert.equal(bloqueado.status, 403);
  assert.equal(bloqueado.body.code, "ACEITE_PENDENTE");
});

test("rotas públicas e de saúde não dependem de aceite", async () => {
  await publicar();
  await ativar(["cliente", "admin", "comercial", "vendedor", "marketing", "logistica", "groomer"]);
  assert.equal((await http("GET", "/public/legal/documentos")).status, 200);
  assert.equal((await http("GET", "/public/privacidade/canal")).status, 200);
  assert.equal((await http("GET", "/public/natal-2026/config")).status, 200);
  assert.equal((await fetch(`${base.replace("/api", "")}/health/live`)).status, 200);
});

test("liberação de limites para varredura só vale fora de produção e com banco local", async () => {
  const { limitesDesativadosParaVarredura } = await import("../src/utils/limitesHomologacao.js");
  const original = { ...process.env };
  try {
    Object.assign(process.env, { HOMOLOG_SEM_LIMITES: "true", NODE_ENV: "production", MONGO_URI: "mongodb://127.0.0.1:27017/x" });
    assert.equal(limitesDesativadosParaVarredura(), false);
    Object.assign(process.env, { NODE_ENV: "development", MONGO_URI: "mongodb+srv://usuario:senha@cluster/x" });
    assert.equal(limitesDesativadosParaVarredura(), false);
    Object.assign(process.env, { MONGO_URI: "mongodb://127.0.0.1:27017/x", HOMOLOG_SEM_LIMITES: "false" });
    assert.equal(limitesDesativadosParaVarredura(), false);
    process.env.HOMOLOG_SEM_LIMITES = "true";
    assert.equal(limitesDesativadosParaVarredura(), true);
  } finally {
    for (const chave of ["HOMOLOG_SEM_LIMITES", "NODE_ENV", "MONGO_URI"]) {
      if (original[chave] === undefined) delete process.env[chave]; else process.env[chave] = original[chave];
    }
  }
});

test("filtros administrativos recusam valores desconhecidos (achado do ZAP)", async () => {
  const admin = await criar({ tipo: "admin" });
  const token = await entrar(admin);
  assert.equal((await http("GET", "/admin/privacidade/solicitacoes?status=abertas", { token })).status, 200);
  assert.equal((await http("GET", "/admin/privacidade/solicitacoes?status=" + encodeURIComponent("abertas AND 1=1 -- "), { token })).status, 400);
  assert.equal((await http("GET", "/admin/privacidade/solicitacoes?categoria=" + encodeURIComponent("acesso' OR '1'='1"), { token })).status, 400);
  // O parser "simple" do Express 5 não cria objetos: "status[$ne]" é outro nome de
  // parâmetro, ignorado — nunca vira operador do MongoDB.
  assert.equal((await http("GET", "/admin/privacidade/solicitacoes?status[$ne]=x", { token })).status, 200);
});

test("a API não anuncia a tecnologia do servidor (X-Powered-By)", async () => {
  const resposta = await fetch(`${base}/public/legal/documentos`);
  assert.equal(resposta.headers.get("x-powered-by"), null);
  assert.equal(resposta.headers.get("x-content-type-options"), "nosniff");
});
