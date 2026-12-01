import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

// Testes de integração (HTTP real + MongoDB em memória) da segurança da conta,
// e-mails transacionais, documentos legais, aceite obrigatório e LGPD.
// Nenhum dado real e nenhum envio real: o provedor de e-mail é o de memória.

Object.assign(process.env, {
  NODE_ENV: "test",
  JWT_SECRET: "segredo-de-teste-seguranca-privacidade-0001",
  EMAIL_ENABLED: "true",
  EMAIL_FROM: "Central Teste <no-reply@teste.local>",
  APP_PUBLIC_URL: "https://central.teste.local",
  MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64"),
  EMAIL_LIMITE_DIARIO: "1000",
  EMAIL_LIMITE_MENSAL: "5000",
  EMAIL_MAX_TENTATIVAS: "3",
  SENHA_VERIFICAR_VAZAMENTO: "false",
  CLOUDINARY_CLOUD_NAME: "teste",
  CLOUDINARY_API_KEY: "teste",
  CLOUDINARY_API_SECRET: "teste",
});

const { createApp } = await import("../src/app.js");
const { default: Usuario } = await import("../src/models/Usuario.js");
const { Sessao, TokenSeguranca, EmailEnvio, EventoSeguranca, ContadorUso } = await import("../src/models/seguranca.js");
const { DocumentoLegal, AceiteDocumento, SolicitacaoTitular, ConfiguracaoPrivacidade } = await import("../src/models/privacidade.js");
const { definirProvedorEmail, enviarEmail } = await import("../src/services/email/emailService.js");
const { criarProvedorMemoria, ErroProvedorEmail } = await import("../src/services/email/provedores.js");
const { limparCacheRequisitos } = await import("../src/services/documentoLegalService.js");
const { hotp, passoAtual, base32Decodificar } = await import("../src/services/totpService.js");
const { validarSenhaLocal } = await import("../src/services/senhaPolicyService.js");

let replSet;
let server;
let base;
const provedor = criarProvedorMemoria();
let ipSeq = 1;
const novoIp = () => `10.1.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: "seguranca-privacidade" });
  await Promise.all([Usuario, Sessao, TokenSeguranca, EmailEnvio, EventoSeguranca, ContadorUso, DocumentoLegal, AceiteDocumento, SolicitacaoTitular].map((m) => m.syncIndexes()));
  definirProvedorEmail(provedor);
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  definirProvedorEmail(null);
  server?.close();
  await mongoose.disconnect();
  await replSet?.stop();
});

beforeEach(async () => {
  provedor.limpar();
  limparCacheRequisitos();
  await Promise.all([
    Usuario.deleteMany({}), Sessao.deleteMany({}), TokenSeguranca.deleteMany({}), EmailEnvio.deleteMany({}),
    ContadorUso.deleteMany({}), DocumentoLegal.collection.deleteMany({}), AceiteDocumento.collection.deleteMany({}),
    SolicitacaoTitular.deleteMany({}), ConfiguracaoPrivacidade.deleteMany({}), EventoSeguranca.collection.deleteMany({}),
  ]);
  process.env.EMAIL_ENABLED = "true";
  delete process.env.MFA_OBRIGATORIO_PERFIS;
});

const http = async (metodo, caminho, { token, body, ip = novoIp() } = {}) => {
  const resposta = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": ip,
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const textoResposta = await resposta.text();
  let corpo;
  try { corpo = JSON.parse(textoResposta); } catch { corpo = textoResposta; }
  return { status: resposta.status, body: corpo, headers: resposta.headers };
};

const SENHA = "frase longa de teste 2026";
const criarUsuario = async (extra = {}) => Usuario.create({
  nomeResponsavel: "Pessoa Teste",
  email: `pessoa${crypto.randomBytes(4).toString("hex")}@teste.local`,
  senha: await bcrypt.hash(SENHA, 4),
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

const tokenDoEmail = (mensagem) => {
  const encontrado = /#token=([A-Za-z0-9_%-]+)/.exec(mensagem.texto);
  assert.ok(encontrado, "e-mail sem link com token");
  return decodeURIComponent(encontrado[1]);
};

const ultimoEmailPara = (email) => [...provedor.mensagens].reverse().find((m) => m.para === email);

const codigoTotp = (segredo, deslocamento = 0) => hotp(segredo, passoAtual() + deslocamento);

const publicarDocumentos = async (admin, { exigeNovoAceite = true } = {}) => {
  const ids = {};
  for (const tipo of ["termos_uso", "politica_privacidade"]) {
    const versao = `${(await DocumentoLegal.countDocuments({ tipo })) + 1}.0`;
    const criado = await http("POST", "/admin/privacidade/documentos", { token: admin.token, body: { tipo, versao, conteudo: `# ${tipo} ${versao}\n\nConteúdo de teste.`, origem: "manual" } });
    assert.equal(criado.status, 201, JSON.stringify(criado.body));
    const publicado = await http("POST", `/admin/privacidade/documentos/${criado.body.documento._id}/publicar`, {
      token: admin.token,
      body: { senha: SENHA, confirmacao: "PUBLICAR", exigeNovoAceite },
    });
    assert.equal(publicado.status, 200, JSON.stringify(publicado.body));
    ids[tipo] = publicado.body.documento._id;
  }
  limparCacheRequisitos();
  return ids;
};

const criarAdmin = async () => {
  const usuario = await criarUsuario({ tipo: "admin", nomeResponsavel: "Admin Teste" });
  return { usuario, token: await entrar(usuario) };
};

// ===========================================================================
// Recuperação de senha
test("recuperação: e-mail válido recebe link; banco guarda só o hash; resposta genérica", async () => {
  const usuario = await criarUsuario();
  const resposta = await http("POST", "/auth/senha/esqueci", { body: { email: usuario.email.toUpperCase() } });
  assert.equal(resposta.status, 202);
  assert.match(resposta.body.message, /Se houver uma conta ativa/);
  const mensagem = ultimoEmailPara(usuario.email);
  assert.ok(mensagem);
  assert.match(mensagem.texto, /^Redefinir sua senha/);
  assert.ok(mensagem.html.includes("https://central.teste.local/redefinir-senha#token="));
  const token = tokenDoEmail(mensagem);
  const registro = await TokenSeguranca.findOne({ usuarioId: usuario._id }).lean();
  assert.notEqual(registro.tokenHash, token);
  assert.equal(JSON.stringify(registro).includes(token), false);
  const envio = await EmailEnvio.findOne({ usuarioId: usuario._id }).lean();
  assert.equal(JSON.stringify(envio).includes(token), false);
  assert.equal(envio.destinatarioMascarado.includes(usuario.email), false);
  // Abrir/validar o link não consome o token.
  assert.equal((await http("POST", "/auth/senha/validar-token", { body: { token } })).status, 200);
  assert.equal((await http("POST", "/auth/senha/validar-token", { body: { token } })).status, 200);
});

test("recuperação: e-mail inexistente recebe a mesma resposta e nenhum envio", async () => {
  const resposta = await http("POST", "/auth/senha/esqueci", { body: { email: "ninguem@teste.local" } });
  assert.equal(resposta.status, 202);
  assert.match(resposta.body.message, /Se houver uma conta ativa/);
  assert.equal(provedor.mensagens.length, 0);
});

test("recuperação: contas pendentes, reprovadas, desativadas e encerradas não recebem link", async () => {
  const contas = await Promise.all([
    criarUsuario({ statusCadastro: "pendente" }),
    criarUsuario({ statusCadastro: "reprovado" }),
    criarUsuario({ ativo: false }),
    criarUsuario({ encerradaEm: new Date() }),
  ]);
  for (const conta of contas) {
    assert.equal((await http("POST", "/auth/senha/esqueci", { body: { email: conta.email } })).status, 202);
  }
  assert.equal(provedor.mensagens.length, 0);
});

test("redefinição: válida revoga sessões, notifica, verifica e-mail e não autentica automaticamente", async () => {
  const usuario = await criarUsuario();
  const tokenAntigo = await entrar(usuario);
  await http("POST", "/auth/senha/esqueci", { body: { email: usuario.email } });
  const token = tokenDoEmail(ultimoEmailPara(usuario.email));
  const novaSenha = "outra frase bem comprida 77";
  const resposta = await http("POST", "/auth/senha/redefinir", { body: { token, novaSenha, confirmacaoSenha: novaSenha } });
  assert.equal(resposta.status, 200);
  assert.equal(resposta.body.token, undefined);
  assert.equal((await http("GET", "/auth/me", { token: tokenAntigo })).status, 401);
  assert.equal((await http("POST", "/auth/login", { body: { email: usuario.email, senha: SENHA } })).status, 401);
  assert.equal((await http("POST", "/auth/login", { body: { email: usuario.email, senha: novaSenha } })).status, 200);
  assert.ok(provedor.mensagens.some((m) => m.para === usuario.email && /Senha redefinida/.test(m.texto)));
  assert.ok((await Usuario.findById(usuario._id).lean()).emailVerificadoEm);
});

test("redefinição: token reutilizado, inválido e expirado são recusados", async () => {
  const usuario = await criarUsuario();
  await http("POST", "/auth/senha/esqueci", { body: { email: usuario.email } });
  const token = tokenDoEmail(ultimoEmailPara(usuario.email));
  const senha = "frase nova para validar 01";
  assert.equal((await http("POST", "/auth/senha/redefinir", { body: { token, novaSenha: senha, confirmacaoSenha: senha } })).status, 200);
  const reuso = await http("POST", "/auth/senha/redefinir", { body: { token, novaSenha: `${senha}x`, confirmacaoSenha: `${senha}x` } });
  assert.equal(reuso.status, 400);
  assert.equal(reuso.body.code, "TOKEN_INVALIDO");
  assert.equal((await http("POST", "/auth/senha/redefinir", { body: { token: "a".repeat(43), novaSenha: senha, confirmacaoSenha: senha } })).status, 400);
  assert.equal((await http("POST", "/auth/senha/redefinir", { body: { token: { $ne: null }, novaSenha: senha, confirmacaoSenha: senha } })).status, 400);

  await http("POST", "/auth/senha/esqueci", { body: { email: usuario.email } });
  const expirado = tokenDoEmail(ultimoEmailPara(usuario.email));
  await TokenSeguranca.updateMany({ usuarioId: usuario._id, usadoEm: null }, { $set: { expiraEm: new Date(Date.now() - 1000) } });
  assert.equal((await http("POST", "/auth/senha/redefinir", { body: { token: expirado, novaSenha: senha, confirmacaoSenha: senha } })).status, 400);
});

test("redefinição: novo pedido invalida o link anterior", async () => {
  const usuario = await criarUsuario();
  await http("POST", "/auth/senha/esqueci", { body: { email: usuario.email } });
  const primeiro = tokenDoEmail(ultimoEmailPara(usuario.email));
  await http("POST", "/auth/senha/esqueci", { body: { email: usuario.email } });
  assert.equal((await http("POST", "/auth/senha/validar-token", { body: { token: primeiro } })).status, 400);
});

test("redefinição: uso simultâneo do mesmo token só tem um sucesso", async () => {
  const usuario = await criarUsuario();
  await http("POST", "/auth/senha/esqueci", { body: { email: usuario.email } });
  const token = tokenDoEmail(ultimoEmailPara(usuario.email));
  const resultados = await Promise.all(Array.from({ length: 5 }, (_, i) => {
    const senha = `frase simultanea numero ${i}x`;
    return http("POST", "/auth/senha/redefinir", { body: { token, novaSenha: senha, confirmacaoSenha: senha } });
  }));
  assert.equal(resultados.filter((r) => r.status === 200).length, 1);
});

test("recuperação: tentativas excessivas por e-mail não geram mais envios", async () => {
  const usuario = await criarUsuario();
  for (let i = 0; i < 6; i += 1) {
    assert.equal((await http("POST", "/auth/senha/esqueci", { body: { email: usuario.email } })).status, 202);
  }
  assert.equal(provedor.mensagens.filter((m) => m.para === usuario.email).length, 3);
});

test("política de senha: comuns, curtas e com dados pessoais são recusadas", async () => {
  assert.equal(validarSenhaLocal("12345678901").valida, false);
  assert.equal(validarSenhaLocal("curta").valida, false);
  assert.equal(validarSenhaLocal("atualpet123").valida, false);
  assert.equal(validarSenhaLocal("mariasilva2026!", { email: "mariasilva@x.com" }).valida, false);
  assert.equal(validarSenhaLocal("cavalo correto bateria grampo").valida, true);
  const usuario = await criarUsuario();
  await http("POST", "/auth/senha/esqueci", { body: { email: usuario.email } });
  const token = tokenDoEmail(ultimoEmailPara(usuario.email));
  const fraca = await http("POST", "/auth/senha/redefinir", { body: { token, novaSenha: "1234567890", confirmacaoSenha: "1234567890" } });
  assert.equal(fraca.status, 400);
  // Senha recusada não consome o token.
  assert.equal((await http("POST", "/auth/senha/validar-token", { body: { token } })).status, 200);
});

// ===========================================================================
// Alteração de senha, sessões e login
test("alteração de senha: senha atual incorreta é recusada; correta revoga outras sessões", async () => {
  const usuario = await criarUsuario();
  const sessaoA = await entrar(usuario);
  const sessaoB = await entrar(usuario);
  const nova = "minha nova frase segura 9";
  const errada = await http("POST", "/conta/senha", { token: sessaoA, body: { senhaAtual: "errada", novaSenha: nova, confirmacaoSenha: nova } });
  assert.equal(errada.status, 403);
  const certa = await http("POST", "/conta/senha", { token: sessaoA, body: { senhaAtual: SENHA, novaSenha: nova, confirmacaoSenha: nova } });
  assert.equal(certa.status, 200);
  assert.ok(certa.body.token);
  assert.equal((await http("GET", "/conta/sessoes", { token: sessaoB })).status, 401);
  assert.equal((await http("GET", "/conta/sessoes", { token: sessaoA })).status, 401);
  assert.equal((await http("GET", "/conta/sessoes", { token: certa.body.token })).status, 200);
  assert.ok(provedor.mensagens.some((m) => m.para === usuario.email && /Senha alterada/.test(m.texto)));
});

test("sessões: lista identifica a atual, encerra uma específica e as demais; isolamento entre usuários", async () => {
  const usuario = await criarUsuario();
  const outro = await criarUsuario();
  const tokenOutro = await entrar(outro);
  const a = await entrar(usuario);
  const b = await entrar(usuario);
  const lista = await http("GET", "/conta/sessoes", { token: a });
  assert.equal(lista.body.sessoes.length, 2);
  assert.equal(lista.body.sessoes.filter((s) => s.atual).length, 1);
  const sessaoB = lista.body.sessoes.find((s) => !s.atual);
  assert.equal(sessaoB.navegador, "Chrome");
  // Outro usuário não encerra sessão alheia (BOLA).
  assert.equal((await http("DELETE", `/conta/sessoes/${sessaoB._id}`, { token: tokenOutro })).status, 404);
  assert.equal((await http("DELETE", `/conta/sessoes/${sessaoB._id}`, { token: a })).status, 200);
  assert.equal((await http("GET", "/conta/sessoes", { token: b })).status, 401);
  const c = await entrar(usuario);
  const encerrar = await http("POST", "/conta/sessoes/encerrar-outras", { token: a });
  assert.equal(encerrar.status, 200);
  assert.equal((await http("GET", "/conta/sessoes", { token: c })).status, 401);
  assert.equal((await http("GET", "/conta/sessoes", { token: encerrar.body.token })).status, 200);
  // Logout revoga a sessão atual.
  assert.equal((await http("POST", "/auth/logout", { token: encerrar.body.token })).status, 204);
  assert.equal((await http("GET", "/conta/sessoes", { token: encerrar.body.token })).status, 401);
});

test("JWT anterior à implantação (sem sessão) continua aceito e é revogado por 'encerrar outras'", async () => {
  const usuario = await criarUsuario();
  const legado = jwt.sign({ id: usuario._id, tipo: usuario.tipo, tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: "8h", algorithm: "HS256" });
  assert.equal((await http("GET", "/auth/me", { token: legado })).status, 200);
  const atual = await entrar(usuario);
  assert.equal((await http("POST", "/conta/sessoes/encerrar-outras", { token: atual })).status, 200);
  assert.equal((await http("GET", "/auth/me", { token: legado })).status, 401);
});

test("tokens de propósito específico não servem como token de acesso", async () => {
  const usuario = await criarUsuario();
  const desafio = jwt.sign({ purpose: "mfa_login", uid: String(usuario._id), id: usuario._id, tipo: "cliente", tv: 0 }, process.env.JWT_SECRET, { algorithm: "HS256" });
  assert.equal((await http("GET", "/auth/me", { token: desafio })).status, 401);
});

test("login: falha registra evento sem revelar existência da conta", async () => {
  const usuario = await criarUsuario();
  const inexistente = await http("POST", "/auth/login", { body: { email: "nao@existe.local", senha: "x" } });
  const errada = await http("POST", "/auth/login", { body: { email: usuario.email, senha: "x" } });
  assert.equal(inexistente.status, 401);
  assert.deepEqual(inexistente.body, errada.body);
  assert.equal(await EventoSeguranca.countDocuments({ usuarioId: usuario._id, tipo: "login_falha" }), 1);
});

// ===========================================================================
// Alteração e verificação de e-mail
test("alteração de e-mail: duplicado é recusado; conta comum confirma só pelo novo endereço", async () => {
  const usuario = await criarUsuario();
  const outro = await criarUsuario();
  const token = await entrar(usuario);
  const duplicado = await http("POST", "/conta/email", { token, body: { novoEmail: outro.email, senha: SENHA } });
  assert.equal(duplicado.status, 409);
  const semSenha = await http("POST", "/conta/email", { token, body: { novoEmail: "novo@teste.local", senha: "errada" } });
  assert.equal(semSenha.status, 403);
  const pedido = await http("POST", "/conta/email", { token, body: { novoEmail: "Novo@Teste.local", senha: SENHA } });
  assert.equal(pedido.status, 202);
  assert.equal(pedido.body.exigeConfirmacaoAntigo, false);
  assert.ok(provedor.mensagens.some((m) => m.para === usuario.email && /Pedido de alteração de e-mail/.test(m.texto)));
  // O e-mail só muda após a confirmação.
  assert.equal((await Usuario.findById(usuario._id).lean()).email, usuario.email);
  const confirmacao = tokenDoEmail(ultimoEmailPara("novo@teste.local"));
  const resposta = await http("POST", "/auth/email/confirmar-alteracao", { body: { acao: "novo", token: confirmacao } });
  assert.equal(resposta.status, 200);
  assert.equal(resposta.body.concluida, true);
  const atualizado = await Usuario.findById(usuario._id).lean();
  assert.equal(atualizado.email, "novo@teste.local");
  assert.ok(atualizado.emailVerificadoEm);
  assert.equal(String(atualizado._id), String(usuario._id));
  assert.equal((await http("GET", "/auth/me", { token })).status, 401);
});

test("alteração de e-mail: conta privilegiada exige confirmação do endereço antigo; cancelamento funciona", async () => {
  const { usuario, token } = await criarAdmin();
  await http("POST", "/conta/email", { token, body: { novoEmail: "admin.novo@teste.local", senha: SENHA } });
  const novo = tokenDoEmail(ultimoEmailPara("admin.novo@teste.local"));
  const antigo = tokenDoEmail(ultimoEmailPara(usuario.email));
  const primeira = await http("POST", "/auth/email/confirmar-alteracao", { body: { acao: "novo", token: novo } });
  assert.equal(primeira.body.concluida, false);
  assert.equal((await Usuario.findById(usuario._id).lean()).email, usuario.email);
  const segunda = await http("POST", "/auth/email/confirmar-alteracao", { body: { acao: "antigo", token: antigo } });
  assert.equal(segunda.body.concluida, true);
  assert.equal((await Usuario.findById(usuario._id).lean()).email, "admin.novo@teste.local");

  const outro = await criarUsuario();
  const t2 = await entrar(outro);
  await http("POST", "/conta/email", { token: t2, body: { novoEmail: "golpista@teste.local", senha: SENHA } });
  const aviso = ultimoEmailPara(outro.email);
  const cancelar = /acao=cancelar#token=([A-Za-z0-9_%-]+)/.exec(aviso.texto)[1];
  assert.equal((await http("POST", "/auth/email/cancelar-alteracao", { body: { token: decodeURIComponent(cancelar) } })).status, 200);
  const tokenNovo = tokenDoEmail(ultimoEmailPara("golpista@teste.local"));
  assert.equal((await http("POST", "/auth/email/confirmar-alteracao", { body: { acao: "novo", token: tokenNovo } })).status, 400);
  assert.equal((await Usuario.findById(outro._id).lean()).email, outro.email);
});

test("verificação de e-mail: reenvio limitado e confirmação marca a conta", async () => {
  const usuario = await criarUsuario();
  const token = await entrar(usuario);
  assert.equal((await http("POST", "/conta/email/verificacao", { token })).status, 202);
  assert.equal((await http("POST", "/conta/email/verificacao", { token })).status, 429);
  const link = tokenDoEmail(ultimoEmailPara(usuario.email));
  assert.equal((await http("POST", "/auth/email/verificar", { body: { token: link } })).status, 200);
  assert.ok((await Usuario.findById(usuario._id).lean()).emailVerificadoEm);
  assert.equal((await http("POST", "/auth/email/verificar", { body: { token: link } })).status, 400);
});

test("contas existentes não são marcadas como verificadas sem evidência", async () => {
  const usuario = await criarUsuario();
  const token = await entrar(usuario);
  const perfil = await http("GET", "/conta/perfil", { token });
  assert.equal(perfil.body.perfil.emailVerificado, false);
});

// ===========================================================================
// Serviço de e-mail
test("e-mail: falhas transitórias são repetidas; permanentes não; idempotência evita duplicidade", async () => {
  provedor.simularFalhas([
    new ErroProvedorEmail("rate_limit_exceeded", { transitorio: true }),
    new ErroProvedorEmail("application_error", { transitorio: true }),
  ]);
  const ok = await enviarEmail({ tipo: "alerta_seguranca", para: "a@teste.local", chaveIdempotencia: "teste/1", dados: { descricao: "x", em: new Date() } });
  assert.equal(ok.status, "enviado");
  assert.equal((await EmailEnvio.findOne({ chaveIdempotencia: "teste/1" }).lean()).tentativas, 3);
  const repetido = await enviarEmail({ tipo: "alerta_seguranca", para: "a@teste.local", chaveIdempotencia: "teste/1", dados: { descricao: "x", em: new Date() } });
  assert.equal(repetido.duplicado, true);
  assert.equal(provedor.mensagens.length, 1);

  provedor.simularFalhas([new ErroProvedorEmail("validation_error", { transitorio: false })]);
  const falha = await enviarEmail({ tipo: "alerta_seguranca", para: "b@teste.local", chaveIdempotencia: "teste/2", dados: { descricao: "x", em: new Date() } });
  assert.equal(falha.status, "falhou");
  // Erro permanente: uma única tentativa.
  assert.equal((await EmailEnvio.findOne({ chaveIdempotencia: "teste/2" }).lean()).tentativas, 1);
  assert.equal(await EventoSeguranca.countDocuments({ tipo: "email_falha" }), 1);
});

test("e-mail: franquia diária bloqueia excesso e reserva parte para e-mails críticos", async () => {
  process.env.EMAIL_LIMITE_DIARIO = "5";
  process.env.EMAIL_RESERVA_CRITICA_PCT = "40";
  try {
    const normal = [];
    for (let i = 0; i < 4; i += 1) {
      normal.push((await enviarEmail({ tipo: "termos_atualizados", para: `n${i}@teste.local`, chaveIdempotencia: `normal/${i}`, dados: { documentos: "x", url: "https://x" } })).status);
    }
    assert.deepEqual(normal, ["enviado", "enviado", "enviado", "bloqueado_cota"]);
    const criticos = [];
    for (let i = 0; i < 3; i += 1) {
      criticos.push((await enviarEmail({ tipo: "alerta_seguranca", para: `c${i}@teste.local`, chaveIdempotencia: `critico/${i}`, dados: { descricao: "x", em: new Date() } })).status);
    }
    assert.deepEqual(criticos, ["enviado", "enviado", "bloqueado_cota"]);
    assert.ok(await EventoSeguranca.exists({ tipo: "email_cota_alerta" }));
  } finally {
    process.env.EMAIL_LIMITE_DIARIO = "1000";
    delete process.env.EMAIL_RESERVA_CRITICA_PCT;
  }
});

test("e-mail: desligado ou sem configuração não envia nem quebra o fluxo", async () => {
  process.env.EMAIL_ENABLED = "false";
  const desligado = await enviarEmail({ tipo: "alerta_seguranca", para: "x@teste.local", chaveIdempotencia: "off/1", dados: { descricao: "x", em: new Date() } });
  assert.equal(desligado.status, "desativado");
  const usuario = await criarUsuario();
  assert.equal((await http("POST", "/auth/senha/esqueci", { body: { email: usuario.email } })).status, 202);
  assert.equal(provedor.mensagens.length, 0);

  process.env.EMAIL_ENABLED = "true";
  definirProvedorEmail(null);
  try {
    delete process.env.RESEND_API_KEY;
    const semChave = await enviarEmail({ tipo: "alerta_seguranca", para: "y@teste.local", chaveIdempotencia: "off/2", dados: { descricao: "x", em: new Date() } });
    assert.equal(semChave.status, "falhou");
    assert.equal(semChave.erro, "configuracao_ausente");
  } finally {
    definirProvedorEmail(provedor);
  }
});

test("e-mail: templates têm HTML e texto, escapam conteúdo e não têm imagens remotas", async () => {
  await enviarEmail({ tipo: "alerta_seguranca", para: "z@teste.local", chaveIdempotencia: "tpl/1", dados: { nome: "<script>x</script>", descricao: "teste", em: new Date() } });
  const [mensagem] = provedor.mensagens;
  assert.ok(mensagem.html.includes("&lt;script&gt;"));
  // Só o logo embutido (cid:), nenhuma imagem remota que permita rastrear a abertura.
  assert.match(mensagem.html, /<img src="cid:logo-atualpet"/);
  assert.equal(/<img[^>]+src="https?:/i.test(mensagem.html), false);
  assert.equal(mensagem.anexos[0].contentId, "logo-atualpet");
  assert.ok(mensagem.anexos[0].conteudo.length > 1000);
  assert.ok(mensagem.texto.length > 20);
});

// ===========================================================================
// 2FA
const ativarMfa = async (token) => {
  const inicio = await http("POST", "/conta/2fa/iniciar", { token, body: { senha: SENHA } });
  assert.equal(inicio.status, 200, JSON.stringify(inicio.body));
  assert.match(inicio.body.uri, /^otpauth:\/\/totp\//);
  const confirmacao = await http("POST", "/conta/2fa/confirmar", { token, body: { codigo: codigoTotp(inicio.body.segredo) } });
  assert.equal(confirmacao.status, 200, JSON.stringify(confirmacao.body));
  return { segredo: inicio.body.segredo, codigos: confirmacao.body.codigosRecuperacao };
};

test("2FA: ativação, login em duas etapas, código repetido e de recuperação de uso único", async () => {
  const usuario = await criarUsuario();
  const token = await entrar(usuario);
  const { segredo, codigos } = await ativarMfa(token);
  assert.equal(codigos.length, 10);
  const armazenado = await Usuario.findById(usuario._id).select("+mfa.segredoCifrado +mfa.codigosRecuperacao").lean();
  assert.equal(armazenado.mfa.segredoCifrado.includes(segredo), false);
  assert.equal(armazenado.mfa.codigosRecuperacao.includes(codigos[0]), false);
  assert.equal((await http("GET", "/conta/perfil", { token })).body.perfil.mfa.ativo, true);

  const etapa1 = await http("POST", "/auth/login", { body: { email: usuario.email, senha: SENHA } });
  assert.equal(etapa1.body.mfaObrigatorio, true);
  assert.equal(etapa1.body.token, undefined);
  const errado = await http("POST", "/auth/login/2fa", { body: { desafio: etapa1.body.desafio, codigo: "000000" } });
  assert.equal(errado.status, 401);
  const codigo = codigoTotp(segredo, 1);
  const certo = await http("POST", "/auth/login/2fa", { body: { desafio: etapa1.body.desafio, codigo } });
  assert.equal(certo.status, 200);
  assert.ok(certo.body.token);
  // O desafio vale para um único login; o mesmo código também não pode ser reutilizado.
  const reuso = await http("POST", "/auth/login/2fa", { body: { desafio: etapa1.body.desafio, codigo } });
  assert.equal(reuso.status, 401);
  const etapa1b = await http("POST", "/auth/login", { body: { email: usuario.email, senha: SENHA } });
  assert.equal((await http("POST", "/auth/login/2fa", { body: { desafio: etapa1b.body.desafio, codigo } })).status, 401);
  const recuperacao = await http("POST", "/auth/login/2fa", { body: { desafio: etapa1b.body.desafio, codigo: codigos[0].toLowerCase() } });
  assert.equal(recuperacao.status, 200);
  // Zera o limite de tentativas (já testado à parte) para isolar a reutilização do código.
  await ContadorUso.deleteMany({ _id: /mfa-login/ });
  const etapa1c = await http("POST", "/auth/login", { body: { email: usuario.email, senha: SENHA } });
  assert.equal((await http("POST", "/auth/login/2fa", { body: { desafio: etapa1c.body.desafio, codigo: codigos[0] } })).status, 401);
  // Desafio não é token de acesso.
  assert.equal((await http("GET", "/auth/me", { token: etapa1.body.desafio })).status, 401);
});

test("2FA: força bruta é limitada por conta", async () => {
  const usuario = await criarUsuario();
  const token = await entrar(usuario);
  await ativarMfa(token);
  const etapa1 = await http("POST", "/auth/login", { body: { email: usuario.email, senha: SENHA } });
  const status = [];
  for (let i = 0; i < 6; i += 1) {
    status.push((await http("POST", "/auth/login/2fa", { body: { desafio: etapa1.body.desafio, codigo: String(100000 + i) } })).status);
  }
  assert.deepEqual(status, [401, 401, 401, 401, 401, 429]);
});

test("2FA: desativação exige senha e código; recuperação administrativa é auditada", async () => {
  const usuario = await criarUsuario();
  const token = await entrar(usuario);
  const { segredo } = await ativarMfa(token);
  assert.equal((await http("POST", "/conta/2fa/desativar", { token, body: { senha: SENHA, codigo: "111111" } })).status, 403);
  const admin = await criarAdmin();
  // Sem permissão `usuarios`, um gestor de privacidade não remove 2FA alheio.
  const comercial = await criarUsuario({ tipo: "comercial", permissoes: { privacidade: true } });
  const tComercial = await entrar(comercial);
  const pedido = { senha: SENHA, metodo: "videochamada", confirmacao: "REDEFINIR 2FA", motivo: "Titular perdeu o celular; identidade confirmada por vídeo em 30/11." };
  assert.equal((await http("POST", `/admin/privacidade/usuarios/${usuario._id}/2fa/redefinir`, { token: tComercial, body: pedido })).status, 403);
  // Justificativa curta, sem confirmação ou sem método: recusado.
  assert.equal((await http("POST", `/admin/privacidade/usuarios/${usuario._id}/2fa/redefinir`, { token: admin.token, body: { ...pedido, motivo: "curto" } })).status, 400);
  assert.equal((await http("POST", `/admin/privacidade/usuarios/${usuario._id}/2fa/redefinir`, { token: admin.token, body: { ...pedido, confirmacao: "sim" } })).status, 400);
  assert.equal((await http("POST", `/admin/privacidade/usuarios/${usuario._id}/2fa/redefinir`, { token: admin.token, body: { ...pedido, metodo: "" } })).status, 400);
  // Própria conta: proibido.
  assert.equal((await http("POST", `/admin/privacidade/usuarios/${admin.usuario._id}/2fa/redefinir`, { token: admin.token, body: pedido })).status, 409);
  const redefinido = await http("POST", `/admin/privacidade/usuarios/${usuario._id}/2fa/redefinir`, { token: admin.token, body: pedido });
  assert.equal(redefinido.status, 200);
  const semSegredos = await Usuario.findById(usuario._id).select("+mfa.segredoCifrado +mfa.codigosRecuperacao").lean();
  assert.equal(semSegredos.mfa.segredoCifrado, undefined);
  assert.equal(semSegredos.mfa.codigosRecuperacao, undefined);
  assert.ok(provedor.mensagens.some((m) => m.para === usuario.email && /removeu a autenticação em dois fatores/.test(m.texto)));
  assert.equal((await Usuario.findById(usuario._id).lean()).mfa.ativo, false);
  assert.ok(await EventoSeguranca.exists({ tipo: "mfa_redefinido_admin", atorId: admin.usuario._id }));
  assert.equal((await http("GET", "/auth/me", { token })).status, 401);
  void segredo;
});

test("2FA obrigatório por perfil bloqueia o uso até a ativação", async () => {
  process.env.MFA_OBRIGATORIO_PERFIS = "admin";
  const { token } = await criarAdmin();
  const bloqueado = await http("GET", "/conta/sessoes", { token });
  assert.equal(bloqueado.status, 403);
  assert.equal(bloqueado.body.code, "MFA_OBRIGATORIO");
  assert.equal((await http("GET", "/auth/me", { token })).body.pendencia, "MFA_OBRIGATORIO");
  await ativarMfa(token);
  assert.equal((await http("GET", "/conta/sessoes", { token })).status, 200);
});

// ===========================================================================
// Documentos legais e aceite obrigatório
test("documentos: publicação imutável, hash e versões; públicos só após publicação", async () => {
  const admin = await criarAdmin();
  assert.equal((await http("GET", "/public/legal/documentos/termos_uso")).body.code, "DOCUMENTO_EM_ELABORACAO");
  const ids = await publicarDocumentos(admin);
  const publico = await http("GET", "/public/legal/documentos/termos_uso");
  assert.equal(publico.status, 200);
  assert.match(publico.body.documento.hashConteudo, /^[a-f0-9]{64}$/);
  const editar = await http("PATCH", `/admin/privacidade/documentos/${ids.termos_uso}`, { token: admin.token, body: { conteudo: "alterado" } });
  assert.equal(editar.status, 409);
  assert.equal((await http("DELETE", `/admin/privacidade/documentos/${ids.termos_uso}`, { token: admin.token })).status, 409);
  await DocumentoLegal.updateOne({ _id: ids.termos_uso }, { $set: { conteudo: "fraude" } });
  assert.notEqual((await DocumentoLegal.findById(ids.termos_uso).lean()).conteudo, "fraude");
  const semSenha = await http("POST", "/admin/privacidade/documentos", { token: admin.token, body: { tipo: "termos_uso", versao: "9.0", conteudo: "x", origem: "manual" } });
  const publicarSemSenha = await http("POST", `/admin/privacidade/documentos/${semSenha.body.documento._id}/publicar`, { token: admin.token, body: { confirmacao: "PUBLICAR", senha: "errada" } });
  assert.equal(publicarSemSenha.status, 403);
});

test("documentos: minuta do repositório pode virar rascunho", async () => {
  const admin = await criarAdmin();
  const criado = await http("POST", "/admin/privacidade/documentos", { token: admin.token, body: { tipo: "politica_privacidade", versao: "0.1", origem: "minuta" } });
  assert.equal(criado.status, 201, JSON.stringify(criado.body));
  assert.match(criado.body.documento.conteudo, /Política de Privacidade/);
  assert.equal(criado.body.documento.status, "rascunho");
});

test("aceite obrigatório: usuário antigo é bloqueado na API até aceitar; não há aceite retroativo", async () => {
  const admin = await criarAdmin();
  const antigo = await criarUsuario();
  const tokenAntigo = await entrar(antigo);
  const legado = jwt.sign({ id: antigo._id, tipo: antigo.tipo, tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: "8h", algorithm: "HS256" });
  const ids = await publicarDocumentos(admin);
  // Publicado mas não ativado: nada bloqueia.
  assert.equal((await http("GET", "/conta/sessoes", { token: tokenAntigo })).status, 200);
  const ativar = await http("PUT", "/admin/privacidade/configuracao", { token: admin.token, body: { aceiteObrigatorio: true, perfisExigidos: ["cliente", "admin"], senha: SENHA } });
  assert.equal(ativar.status, 200, JSON.stringify(ativar.body));
  limparCacheRequisitos();
  for (const token of [tokenAntigo, legado]) {
    const bloqueado = await http("GET", "/conta/sessoes", { token });
    assert.equal(bloqueado.status, 403);
    assert.equal(bloqueado.body.code, "ACEITE_PENDENTE");
    assert.equal((await http("GET", "/treinamentos", { token })).status, 403);
  }
  assert.equal(await AceiteDocumento.countDocuments({ usuarioId: antigo._id }), 0);
  const me = await http("GET", "/auth/me", { token: tokenAntigo });
  assert.equal(me.status, 200);
  assert.equal(me.body.pendencia, "ACEITE_PENDENTE");
  // Rotas públicas legítimas continuam livres.
  assert.equal((await http("GET", "/public/natal-2026/config")).status, 200);
  assert.equal((await fetch(`${base.replace("/api", "")}/health/live`)).status, 200);
  // Tentativas de burla: caixa desmarcada e versão diferente da vigente.
  const desmarcado = await http("POST", "/conta/aceites", { token: tokenAntigo, body: { manifestacoes: [{ tipo: "termos_uso", documentoId: ids.termos_uso, confirmado: false }] } });
  assert.equal(desmarcado.status, 400);
  const outraVersao = await http("POST", "/conta/aceites", { token: tokenAntigo, body: { manifestacoes: [{ tipo: "termos_uso", documentoId: String(new mongoose.Types.ObjectId()), confirmado: true }] } });
  assert.equal(outraVersao.status, 409);
  const pendentes = await http("GET", "/conta/documentos/pendentes", { token: tokenAntigo });
  assert.equal(pendentes.body.documentos.length, 2);
  const aceite = await http("POST", "/conta/aceites", {
    token: tokenAntigo,
    body: { manifestacoes: [
      { tipo: "termos_uso", documentoId: ids.termos_uso, confirmado: true },
      { tipo: "politica_privacidade", documentoId: ids.politica_privacidade, confirmado: true },
    ] },
  });
  assert.equal(aceite.status, 201);
  assert.equal((await http("GET", "/conta/sessoes", { token: tokenAntigo })).status, 200);
  const registros = await AceiteDocumento.find({ usuarioId: antigo._id }).lean();
  assert.deepEqual(registros.map((r) => r.manifestacao).sort(), ["aceite", "ciencia"]);
  assert.ok(registros.every((r) => r.hashDocumento && r.registradoEm && r.ip));
  // Registros de aceite são imutáveis.
  await assert.rejects(AceiteDocumento.updateOne({ usuarioId: antigo._id }, { $set: { versao: "x" } }));
  await assert.rejects(AceiteDocumento.deleteMany({ usuarioId: antigo._id }));
});

test("aceite: nova versão com novo aceite volta a bloquear; sem novo aceite não bloqueia", async () => {
  const admin = await criarAdmin();
  const usuario = await criarUsuario();
  const token = await entrar(usuario);
  let ids = await publicarDocumentos(admin);
  await http("PUT", "/admin/privacidade/configuracao", { token: admin.token, body: { aceiteObrigatorio: true, perfisExigidos: ["cliente"], senha: SENHA } });
  limparCacheRequisitos();
  const aceitar = async () => http("POST", "/conta/aceites", { token, body: { manifestacoes: Object.entries(ids).map(([tipo, documentoId]) => ({ tipo, documentoId, confirmado: true })) } });
  assert.equal((await aceitar()).status, 201);
  ids = await publicarDocumentos(admin, { exigeNovoAceite: false });
  assert.equal((await http("GET", "/conta/sessoes", { token })).status, 200);
  ids = await publicarDocumentos(admin, { exigeNovoAceite: true });
  assert.equal((await http("GET", "/conta/sessoes", { token })).body.code, "ACEITE_PENDENTE");
  assert.equal((await aceitar()).status, 201);
  assert.equal((await http("GET", "/conta/sessoes", { token })).status, 200);
});

test("aceite: interruptor de ambiente desliga o bloqueio sem alterar o banco", async () => {
  const admin = await criarAdmin();
  const usuario = await criarUsuario();
  const token = await entrar(usuario);
  await publicarDocumentos(admin);
  await http("PUT", "/admin/privacidade/configuracao", { token: admin.token, body: { aceiteObrigatorio: true, perfisExigidos: ["cliente"], senha: SENHA } });
  limparCacheRequisitos();
  assert.equal((await http("GET", "/conta/sessoes", { token })).status, 403);
  process.env.ACEITE_OBRIGATORIO_DESATIVADO = "true";
  limparCacheRequisitos();
  try {
    assert.equal((await http("GET", "/conta/sessoes", { token })).status, 200);
  } finally {
    delete process.env.ACEITE_OBRIGATORIO_DESATIVADO;
    limparCacheRequisitos();
  }
});

test("aceite: novo cadastro registra aceite e ciência quando os documentos estão publicados", async () => {
  const admin = await criarAdmin();
  const ids = await publicarDocumentos(admin);
  await http("PUT", "/admin/privacidade/configuracao", { token: admin.token, body: { aceiteObrigatorio: true, perfisExigidos: ["cliente"], senha: SENHA } });
  limparCacheRequisitos();
  const dados = {
    nomeResponsavel: "Novo Distribuidor", email: "novo.distribuidor@teste.local", senha: "frase longa cadastro 1", confirmarSenha: "frase longa cadastro 1",
    razaoSocial: "Distribuidora Teste LTDA", nomeFantasia: "Distribuidora Teste", cnpj: "11.222.333/0001-81", telefone: "(21) 99876-5432", whatsapp: "(21) 99876-5432",
  };
  const semAceite = await http("POST", "/auth/cadastro", { body: dados });
  assert.equal(semAceite.status, 400);
  const comAceite = await http("POST", "/auth/cadastro", { body: { ...dados, aceites: {
    termos_uso: { documentoId: ids.termos_uso, confirmado: true },
    politica_privacidade: { documentoId: ids.politica_privacidade, confirmado: true },
  } } });
  assert.equal(comAceite.status, 201, JSON.stringify(comAceite.body));
  const criado = await Usuario.findOne({ email: dados.email }).lean();
  assert.equal(await AceiteDocumento.countDocuments({ usuarioId: criado._id, origem: "cadastro" }), 2);
  assert.ok(provedor.mensagens.some((m) => m.para === dados.email && /Confirme seu endereço/.test(m.texto)));
});

// ===========================================================================
// LGPD
test("LGPD: canal público exige confirmação do e-mail; prazo legal de 15 dias para acesso", async () => {
  const resposta = await http("POST", "/public/privacidade/solicitacoes", { body: { nome: "Participante", email: "titular@teste.local", relacao: "participante_campanha", categoria: "acesso", descricao: "Quero saber quais dados vocês têm." } });
  assert.equal(resposta.status, 202);
  const pendente = await SolicitacaoTitular.findOne({ "solicitante.email": "titular@teste.local" }).lean();
  assert.equal(pendente.status, "aguardando_confirmacao");
  assert.equal(pendente.prazoEm, null);
  const token = tokenDoEmail(ultimoEmailPara("titular@teste.local"));
  const confirmada = await http("POST", "/public/privacidade/solicitacoes/confirmar", { body: { token } });
  assert.equal(confirmada.status, 200);
  assert.match(confirmada.body.protocolo, /^LGPD-\d{4}-\d{6}$/);
  const aberta = await SolicitacaoTitular.findOne({ _id: pendente._id }).lean();
  assert.equal(aberta.status, "aberta");
  const dias = Math.round((new Date(aberta.prazoEm) - new Date(aberta.abertaEm)) / 86400000);
  assert.equal(dias, 15);
  assert.equal(aberta.prazoTipo, "legal");
  assert.equal((await http("POST", "/public/privacidade/solicitacoes/confirmar", { body: { token } })).status, 400);
  // Campo-isca e dados inválidos.
  assert.equal((await http("POST", "/public/privacidade/solicitacoes", { body: { website: "x", nome: "Bot", email: "bot@x.local", categoria: "acesso", descricao: "spam spam spam" } })).status, 202);
  assert.equal(await SolicitacaoTitular.countDocuments({ "solicitante.email": "bot@x.local" }), 0);
  assert.equal((await http("POST", "/public/privacidade/solicitacoes", { body: { nome: "A", email: "x", categoria: "acesso", descricao: "curta" } })).status, 400);
});

test("LGPD: solicitação da conta, isolamento entre titulares e atendimento administrativo", async () => {
  const titular = await criarUsuario();
  const outro = await criarUsuario();
  const admin = await criarAdmin();
  const tTitular = await entrar(titular);
  const tOutro = await entrar(outro);
  const aberta = await http("POST", "/conta/privacidade/solicitacoes", { token: tTitular, body: { categoria: "correcao", descricao: "Corrigir a razão social cadastrada." } });
  assert.equal(aberta.status, 201);
  const solicitacao = await SolicitacaoTitular.findOne({ protocolo: aberta.body.protocolo }).lean();
  assert.equal(solicitacao.prazoTipo, "interno");
  assert.equal((await http("GET", "/conta/privacidade/solicitacoes", { token: tOutro })).body.solicitacoes.length, 0);
  assert.equal((await http("POST", `/conta/privacidade/solicitacoes/${solicitacao._id}/cancelar`, { token: tOutro })).status, 404);
  // Usuário comum não acessa o painel administrativo.
  assert.equal((await http("GET", "/admin/privacidade/solicitacoes", { token: tOutro })).status, 403);
  const comercial = await criarUsuario({ tipo: "comercial" });
  assert.equal((await http("GET", "/admin/privacidade/resumo", { token: await entrar(comercial) })).status, 403);
  const semResposta = await http("PATCH", `/admin/privacidade/solicitacoes/${solicitacao._id}`, { token: admin.token, body: { status: "concluida" } });
  assert.equal(semResposta.status, 400);
  const concluida = await http("PATCH", `/admin/privacidade/solicitacoes/${solicitacao._id}`, { token: admin.token, body: { status: "concluida", resposta: "Razão social corrigida.", notificarTitular: true, nota: "Conferido no contrato." } });
  assert.equal(concluida.status, 200);
  assert.ok(provedor.mensagens.some((m) => m.para === titular.email && /Razão social corrigida/.test(m.texto)));
  const visao = await http("GET", "/conta/privacidade/solicitacoes", { token: tTitular });
  assert.equal(visao.body.solicitacoes[0].status, "concluida");
  const reabrir = await http("PATCH", `/admin/privacidade/solicitacoes/${solicitacao._id}`, { token: admin.token, body: { status: "aberta" } });
  assert.equal(reabrir.status, 409);
});

test("LGPD: exportação traz só dados do titular, sem segredos nem dados de terceiros", async () => {
  const titular = await criarUsuario({ telefone: "21999990000" });
  const outro = await criarUsuario({ nomeResponsavel: "Terceiro Sigiloso" });
  const token = await entrar(titular);
  await ativarMfa(token);
  const exportacao = await http("GET", "/conta/privacidade/exportacao", { token });
  assert.equal(exportacao.status, 200);
  assert.match(exportacao.headers.get("content-disposition"), /attachment/);
  assert.equal(exportacao.headers.get("cache-control"), "no-store");
  const texto = JSON.stringify(exportacao.body);
  assert.equal(exportacao.body.conta.email, titular.email);
  for (const proibido of ["senha", "segredoCifrado", "codigosRecuperacao", "tokenVersion", "tokenHash", outro.email, "Terceiro Sigiloso"]) {
    assert.equal(texto.includes(proibido), false, `exportação contém ${proibido}`);
  }
});

test("encerramento de conta: pedido com reautenticação, análise, bloqueios e anonimização sem apagar pedidos", async () => {
  const admin = await criarAdmin();
  const titular = await criarUsuario({ telefone: "21999990000", cnpj: "11222333000181", razaoSocial: "Empresa Teste" });
  const token = await entrar(titular);
  assert.equal((await http("POST", "/conta/encerramento", { token, body: { senha: SENHA, confirmacao: "errado" } })).status, 400);
  assert.equal((await http("POST", "/conta/encerramento", { token, body: { senha: "errada", confirmacao: "ENCERRAR MINHA CONTA" } })).status, 403);
  const pedido = await http("POST", "/conta/encerramento", { token, body: { senha: SENHA, confirmacao: "ENCERRAR MINHA CONTA", motivo: "Não uso mais." } });
  assert.equal(pedido.status, 201);
  assert.equal(pedido.body.status, "em_analise");
  // Pedido ainda não executado: a conta continua ativa.
  assert.equal((await http("GET", "/auth/me", { token })).status, 200);
  const solicitacao = await SolicitacaoTitular.findOne({ protocolo: pedido.body.protocolo }).lean();
  const concluirSemExecutar = await http("PATCH", `/admin/privacidade/solicitacoes/${solicitacao._id}`, { token: admin.token, body: { status: "concluida", resposta: "ok" } });
  assert.equal(concluirSemExecutar.status, 409);
  const previa = await http("GET", `/admin/privacidade/solicitacoes/${solicitacao._id}/encerramento/previa`, { token: admin.token });
  assert.deepEqual(previa.body.previa.bloqueios, []);
  const executar = await http("POST", `/admin/privacidade/solicitacoes/${solicitacao._id}/encerramento`, { token: admin.token, body: { senha: SENHA, confirmacao: "ENCERRAR CONTA" } });
  assert.equal(executar.status, 200, JSON.stringify(executar.body));
  const anonimizado = await Usuario.findById(titular._id).lean();
  assert.equal(anonimizado.ativo, false);
  assert.ok(anonimizado.encerradaEm);
  assert.match(anonimizado.email, /@anonimizado\.invalid$/);
  assert.equal(anonimizado.telefone, undefined);
  assert.equal(anonimizado.cnpj, "11222333000181");
  assert.ok([401, 403].includes((await http("GET", "/auth/me", { token })).status));
  assert.equal((await http("POST", "/auth/login", { body: { email: titular.email, senha: SENHA } })).status, 401);
  assert.ok(provedor.mensagens.some((m) => m.para === titular.email && /Conta encerrada/.test(m.texto)));
  assert.equal((await SolicitacaoTitular.findById(solicitacao._id).lean()).status, "concluida");
});

test("encerramento: último administrador e conta própria são protegidos", async () => {
  const admin = await criarAdmin();
  const pedido = await http("POST", "/conta/encerramento", { token: admin.token, body: { senha: SENHA, confirmacao: "ENCERRAR MINHA CONTA" } });
  assert.equal(pedido.status, 201);
  const solicitacao = await SolicitacaoTitular.findOne({ protocolo: pedido.body.protocolo }).lean();
  const proprio = await http("POST", `/admin/privacidade/solicitacoes/${solicitacao._id}/encerramento`, { token: admin.token, body: { senha: SENHA, confirmacao: "ENCERRAR CONTA" } });
  assert.equal(proprio.status, 409);
  const previa = await http("GET", `/admin/privacidade/solicitacoes/${solicitacao._id}/encerramento/previa`, { token: admin.token });
  assert.ok(previa.body.previa.bloqueios.some((b) => /último administrador/.test(b)));
});

test("painel LGPD: resumo, exportação de auditoria (CSV seguro) e permissões", async () => {
  const admin = await criarAdmin();
  const ids = await publicarDocumentos(admin);
  const usuario = await criarUsuario({ nomeResponsavel: "=HYPERLINK(\"x\")" });
  const token = await entrar(usuario);
  await http("POST", "/conta/aceites", { token, body: { manifestacoes: Object.entries(ids).map(([tipo, documentoId]) => ({ tipo, documentoId, confirmado: true })) } });
  const resumo = await http("GET", "/admin/privacidade/resumo", { token: admin.token });
  assert.equal(resumo.status, 200);
  assert.equal(resumo.body.aceites.emDia, 1);
  const pendentes = await http("GET", "/admin/privacidade/aceites/usuarios?situacao=pendente", { token: admin.token });
  assert.equal(pendentes.body.usuarios.some((u) => String(u._id) === String(usuario._id)), false);
  const csv = await http("GET", "/admin/privacidade/aceites/exportacao", { token: admin.token });
  assert.equal(csv.status, 200);
  assert.match(String(csv.body), /usuario_id,documento,versao/);
  assert.ok(await EventoSeguranca.exists({ tipo: "auditoria_exportada" }));
  // Gestor de privacidade delegado (permissão individual) acessa o painel.
  const delegado = await criarUsuario({ tipo: "comercial", permissoes: { privacidade: true } });
  assert.equal((await http("GET", "/admin/privacidade/resumo", { token: await entrar(delegado) })).status, 200);
});

test("consentimentos opcionais: registro, revogação e histórico", async () => {
  const usuario = await criarUsuario();
  const token = await entrar(usuario);
  assert.equal((await http("POST", "/conta/consentimentos", { token, body: { finalidade: "conteudo_incorporado", concedido: true, origem: "banner" } })).status, 201);
  assert.equal((await http("POST", "/conta/consentimentos", { token, body: { finalidade: "conteudo_incorporado", concedido: false, origem: "minha_conta" } })).status, 201);
  assert.equal((await http("POST", "/conta/consentimentos", { token, body: { finalidade: "marketing_inventado", concedido: true } })).status, 400);
  const atual = await http("GET", "/conta/consentimentos", { token });
  assert.equal(atual.body.finalidades[0].concedido, false);
  assert.equal(atual.body.historico.length, 2);
});

test("perfil: usuário só altera campos permitidos (sem mass assignment)", async () => {
  const usuario = await criarUsuario({ cnpj: "11222333000181" });
  const token = await entrar(usuario);
  for (const body of [{ tipo: "admin" }, { cnpj: "000" }, { permissoes: { usuarios: true } }, { tabelaPrecoId: String(new mongoose.Types.ObjectId()) }, { email: "x@y.z" }]) {
    assert.equal((await http("PATCH", "/conta/perfil", { token, body })).status, 400);
  }
  assert.equal((await http("PATCH", "/conta/perfil", { token, body: { nomeResponsavel: "Nome Corrigido", telefone: "(21) 3333-4444" } })).status, 200);
  const atual = await Usuario.findById(usuario._id).lean();
  assert.equal(atual.tipo, "cliente");
  assert.equal(atual.nomeResponsavel, "Nome Corrigido");
});

test("documentos: minuta com marcações [[PENDENTE]] não pode ser publicada", async () => {
  const admin = await criarAdmin();
  const criado = await http("POST", "/admin/privacidade/documentos", { token: admin.token, body: { tipo: "politica_privacidade", versao: "0.9", origem: "minuta" } });
  assert.equal(criado.status, 201);
  const publicar = await http("POST", `/admin/privacidade/documentos/${criado.body.documento._id}/publicar`, { token: admin.token, body: { senha: SENHA, confirmacao: "PUBLICAR" } });
  assert.equal(publicar.status, 409);
  assert.equal(publicar.body.code, "DOCUMENTO_COM_PENDENCIAS");
});

test("minutas oficiais: dados da empresa preenchidos e pendências jurídicas explícitas", async () => {
  const { carregarMinuta } = await import("../src/services/documentoLegalService.js");
  for (const tipo of ["termos_uso", "politica_privacidade", "politica_cookies", "aviso_privacidade_natal_2026"]) {
    const texto = await carregarMinuta(tipo);
    assert.match(texto, /41\.994\.699\/0001-30/, tipo);
    assert.match(texto, /administrativo@orionpet\.com\.br/, tipo);
    assert.equal(/encarregado:\s*[A-Z][a-z]+ [A-Z]/.test(texto), false, `${tipo}: não pode indicar encarregado não designado`);
  }
  // A Política e o Aviso da campanha seguem bloqueados até as confirmações pendentes.
  assert.match(await carregarMinuta("politica_privacidade"), /\[\[PENDENTE: situação do encarregado/);
  assert.match(await carregarMinuta("aviso_privacidade_natal_2026"), /\[\[PENDENTE: informar o link ou anexar o regulamento/);
});
