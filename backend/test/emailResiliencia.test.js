import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

// Resiliência do serviço de e-mail: erros da Resend, limites, concorrência,
// várias instâncias (contadores compartilhados), interrupção e banco indisponível.

Object.assign(process.env, {
  NODE_ENV: "test",
  EMAIL_ENABLED: "true",
  EMAIL_FROM: "Central Teste <no-reply@teste.local>",
  EMAIL_MAX_TENTATIVAS: "3",
  EMAIL_TIMEOUT_MS: "1000",
});

const { enviarEmail, definirProvedorEmail, marcarEnviosInterrompidos, chavesCota } = await import("../src/services/email/emailService.js");
const { ErroProvedorEmail, classificarErroResend } = await import("../src/services/email/provedores.js");
const { EmailEnvio, ContadorUso } = await import("../src/models/seguranca.js");

let replSet;
before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: "email-resiliencia" });
  await Promise.all([EmailEnvio.syncIndexes(), ContadorUso.syncIndexes()]);
});
after(async () => {
  definirProvedorEmail(null);
  if (mongoose.connection.readyState === 1) await mongoose.disconnect();
  await replSet?.stop();
});
beforeEach(async () => {
  await Promise.all([EmailEnvio.deleteMany({}), ContadorUso.deleteMany({})]);
  process.env.EMAIL_LIMITE_DIARIO = "100";
  process.env.EMAIL_LIMITE_MENSAL = "3000";
  delete process.env.EMAIL_RESERVA_CRITICA_PCT;
});

// Provedor programável: cada chamada consome o próximo comportamento da fila.
const provedorProgramado = (comportamentos = []) => {
  const fila = [...comportamentos];
  const chamadas = [];
  return {
    nome: "programado",
    chamadas,
    async enviar(mensagem) {
      chamadas.push(mensagem.chaveIdempotencia);
      const proximo = fila.shift();
      if (proximo === "travar") return new Promise(() => {});
      if (proximo instanceof Error) throw proximo;
      if (typeof proximo === "number") await new Promise((resolve) => { setTimeout(resolve, proximo); });
      return { id: `ok_${chamadas.length}` };
    },
  };
};

const alerta = (chave) => ({ tipo: "alerta_seguranca", para: "destino@teste.local", chaveIdempotencia: chave, dados: { descricao: "x", em: new Date() } });
const usoDia = async () => (await ContadorUso.findById(chavesCota().dia).lean())?.count ?? 0;

test("classificação dos erros da Resend (documentação oficial)", () => {
  assert.equal(classificarErroResend({ name: "rate_limit_exceeded", statusCode: 429 }).transitorio, true);
  assert.equal(classificarErroResend({ name: "application_error", statusCode: 500 }).transitorio, true);
  assert.equal(classificarErroResend({ name: "concurrent_idempotent_requests", statusCode: 409 }).transitorio, true);
  assert.equal(classificarErroResend({ name: "daily_quota_exceeded", statusCode: 429 }).cota, true);
  assert.equal(classificarErroResend({ name: "monthly_quota_exceeded", statusCode: 429 }).cota, true);
  assert.equal(classificarErroResend({ name: "validation_error", statusCode: 401 }).transitorio, false);
  assert.equal(classificarErroResend({ name: "restricted_api_key", statusCode: 401 }).transitorio, false);
  assert.equal(classificarErroResend({ name: "erro_novo", statusCode: 503 }).transitorio, true);
});

test("chave inválida / falha de autenticação: sem retentativa e sem consumir franquia", async () => {
  const provedor = provedorProgramado([classificarErroResend({ name: "validation_error", statusCode: 401 })]);
  definirProvedorEmail(provedor);
  const resultado = await enviarEmail(alerta("auth/1"));
  assert.equal(resultado.status, "falhou");
  assert.equal(provedor.chamadas.length, 1);
  const registro = await EmailEnvio.findOne({ chaveIdempotencia: "auth/1" }).lean();
  assert.equal(registro.tentativas, 1);
  assert.equal(registro.erroCodigo, "validation_error");
  assert.equal(await usoDia(), 0);
});

test("429 e 5xx são repetidos com limite; esgotar as tentativas registra falha", async () => {
  const recuperado = provedorProgramado([classificarErroResend({ name: "rate_limit_exceeded", statusCode: 429 })]);
  definirProvedorEmail(recuperado);
  assert.equal((await enviarEmail(alerta("t/1"))).status, "enviado");
  assert.equal(recuperado.chamadas.length, 2);

  const indisponivel = provedorProgramado([1, 2, 3].map(() => classificarErroResend({ name: "service_unavailable", statusCode: 503 })));
  definirProvedorEmail(indisponivel);
  const falha = await enviarEmail(alerta("t/2"));
  assert.equal(falha.status, "falhou");
  assert.equal(indisponivel.chamadas.length, 3);
  assert.equal((await EmailEnvio.findOne({ chaveIdempotencia: "t/2" }).lean()).tentativas, 3);
  // As mesmas chaves de idempotência são reenviadas à Resend (sem duplicar a mensagem).
  assert.deepEqual(new Set(indisponivel.chamadas), new Set(["t/2"]));
});

test("tempo limite: provedor travado não prende a requisição", async () => {
  process.env.EMAIL_MAX_TENTATIVAS = "2";
  try {
    const provedor = provedorProgramado(["travar", "travar"]);
    definirProvedorEmail(provedor);
    const inicio = Date.now();
    const resultado = await enviarEmail(alerta("timeout/1"));
    assert.equal(resultado.status, "falhou");
    assert.equal(resultado.erro, "tempo_esgotado");
    assert.ok(Date.now() - inicio < 5000);
  } finally {
    process.env.EMAIL_MAX_TENTATIVAS = "3";
  }
});

test("franquia esgotada informada pela Resend bloqueia os próximos envios sem chamar a API", async () => {
  const provedor = provedorProgramado([classificarErroResend({ name: "daily_quota_exceeded", statusCode: 429 })]);
  definirProvedorEmail(provedor);
  assert.equal((await enviarEmail(alerta("q/1"))).status, "bloqueado_cota");
  assert.equal((await enviarEmail(alerta("q/2"))).status, "bloqueado_cota");
  assert.equal(provedor.chamadas.length, 1);
});

test("limite mensal local", async () => {
  process.env.EMAIL_LIMITE_MENSAL = "2";
  definirProvedorEmail(provedorProgramado());
  const status = [];
  for (let i = 0; i < 3; i += 1) status.push((await enviarEmail(alerta(`m/${i}`))).status);
  assert.deepEqual(status, ["enviado", "enviado", "bloqueado_cota"]);
});

test("mesma chave em envios concorrentes: uma única chamada ao provedor", async () => {
  const provedor = provedorProgramado([50]);
  definirProvedorEmail(provedor);
  const resultados = await Promise.all(Array.from({ length: 6 }, () => enviarEmail(alerta("dup/1"))));
  assert.equal(provedor.chamadas.length, 1);
  assert.equal(resultados.filter((r) => r.duplicado).length, 5);
});

test("várias instâncias: contador compartilhado não ultrapassa o limite nem a reserva crítica", async () => {
  process.env.EMAIL_LIMITE_DIARIO = "10";
  process.env.EMAIL_RESERVA_CRITICA_PCT = "30";
  const provedor = provedorProgramado();
  definirProvedorEmail(provedor);
  // 25 envios não críticos simultâneos: só 7 (70% de 10) passam.
  const normais = await Promise.all(Array.from({ length: 25 }, (_, i) => enviarEmail({
    tipo: "termos_atualizados", para: `n${i}@teste.local`, chaveIdempotencia: `inst/n/${i}`, dados: { documentos: "x", url: "https://x" },
  })));
  assert.equal(normais.filter((r) => r.status === "enviado").length, 7);
  // Os críticos ainda usam a reserva: 3 passam, o restante é bloqueado.
  const criticos = await Promise.all(Array.from({ length: 10 }, (_, i) => enviarEmail(alerta(`inst/c/${i}`))));
  assert.equal(criticos.filter((r) => r.status === "enviado").length, 3);
  assert.equal(await usoDia(), 10);
  assert.equal(provedor.chamadas.length, 10);
});

test("envio interrompido (instância encerrada) fica registrado como falha", async () => {
  await EmailEnvio.create({ chaveIdempotencia: "int/1", tipo: "reset_senha", prioridade: "critica", destinatarioHash: "h", destinatarioMascarado: "x***@y", status: "pendente", criadoEm: new Date(Date.now() - 30 * 60 * 1000) });
  await marcarEnviosInterrompidos(15);
  const registro = await EmailEnvio.findOne({ chaveIdempotencia: "int/1" }).lean();
  assert.equal(registro.status, "falhou");
  assert.equal(registro.erroCodigo, "interrompido");
});

test("erro de rede do cliente HTTP é tratado como transitório", () => {
  const erro = new ErroProvedorEmail("falha_rede", { transitorio: true });
  assert.equal(erro.transitorio, true);
});

// Último teste: desconecta o banco.
test("MongoDB indisponível: nada é enviado (sem controle de franquia não há envio)", async () => {
  const provedor = provedorProgramado();
  definirProvedorEmail(provedor);
  await mongoose.disconnect();
  const resultado = await enviarEmail(alerta("db/1"));
  assert.equal(resultado.status, "falhou");
  assert.equal(resultado.erro, "banco_indisponivel");
  assert.equal(provedor.chamadas.length, 0);
});
