// Teste real da integração com a Resend (fora de produção, banco em memória).
//
// A chave NUNCA é digitada, impressa ou gravada por este script: ela é lida do
// Secret Manager (padrão) ou de RESEND_API_KEY já presente no ambiente.
//
// Uso:
//   node src/scripts/testarResendReal.js --somente-erros
//       Testa chave inválida contra a API real (não consome franquia, não envia nada).
//   node src/scripts/testarResendReal.js --para=pessoa@dominio --confirmar [--modelos=reset_senha,alerta_seguranca]
//       Envia 1 exemplo de cada template (15 e-mails, ou só os modelos indicados).
//
// Variáveis opcionais: RESEND_SECRET (padrão atualpet-resend-api-key),
// GCLOUD_PROJECT (padrão atualpet-b2b), GCLOUD_ACCOUNT, EMAIL_FROM.

import { spawnSync } from "node:child_process";
import { MongoMemoryReplSet } from "mongodb-memory-server";

if (process.env.NODE_ENV === "production") {
  console.error("Bloqueado: não execute em produção.");
  process.exit(1);
}

const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const [chave, ...resto] = arg.replace(/^--/, "").split("=");
  return [chave, resto.length ? resto.join("=") : true];
}));

const somenteErros = Boolean(args["somente-erros"]);
const destinatario = typeof args.para === "string" ? args.para.trim().toLowerCase() : "";
if (!somenteErros && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destinatario) || !args.confirmar)) {
  console.error("Informe --para=<e-mail autorizado> e --confirmar (ou use --somente-erros).");
  process.exit(1);
}

const lerChaveDoSecretManager = () => {
  // No Windows o gcloud é um .cmd e exige shell; por isso os parâmetros vindos do
  // ambiente são validados com listas restritas antes de compor o comando.
  const segredo = process.env.RESEND_SECRET || "atualpet-resend-api-key";
  const projeto = process.env.GCLOUD_PROJECT || "atualpet-b2b";
  const conta = process.env.GCLOUD_ACCOUNT || "";
  if (!/^[A-Za-z0-9_-]{1,255}$/.test(segredo) || !/^[a-z][a-z0-9-]{4,29}$/.test(projeto) || (conta && !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(conta))) {
    throw new Error("RESEND_SECRET, GCLOUD_PROJECT ou GCLOUD_ACCOUNT inválidos.");
  }
  const parametros = ["secrets", "versions", "access", "latest", `--secret=${segredo}`, `--project=${projeto}`];
  if (conta) parametros.push(`--account=${conta}`);
  const resultado = spawnSync(process.platform === "win32" ? "gcloud.cmd" : "gcloud", parametros, { encoding: "utf8", shell: process.platform === "win32" });
  if (resultado.status !== 0 || !resultado.stdout.trim()) return "";
  return resultado.stdout.trim();
};

const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
Object.assign(process.env, {
  NODE_ENV: "development",
  EMAIL_ENABLED: "true",
  EMAIL_FROM: process.env.EMAIL_FROM || "Central Atual Pet <no-reply@mail.centralatualpet.com.br>",
  EMAIL_MAX_TENTATIVAS: "2",
  APP_PUBLIC_URL: "https://centralatualpet.com.br",
});

const { default: mongoose } = await import("mongoose");
await mongoose.connect(replSet.getUri("teste-resend"));
const { enviarEmail, definirProvedorEmail } = await import("../services/email/emailService.js");
const { criarProvedorResend } = await import("../services/email/provedores.js");
const { EmailEnvio } = await import("../models/seguranca.js");

const resultados = [];
try {
  // 1. Chave inválida: a API real deve recusar e o serviço deve registrar falha permanente.
  process.env.RESEND_API_KEY = "re_chave_invalida_para_teste_0000000000";
  process.env.EMAIL_DESTINATARIOS_PERMITIDOS = "destino-ficticio@example.com";
  definirProvedorEmail(criarProvedorResend(process.env.RESEND_API_KEY));
  const invalida = await enviarEmail({ tipo: "alerta_seguranca", para: "destino-ficticio@example.com", chaveIdempotencia: `teste-chave-invalida/${Date.now()}`, dados: { descricao: "Teste de chave inválida.", em: new Date() } });
  const registroInvalida = await EmailEnvio.findOne().sort({ criadoEm: -1 }).lean();
  resultados.push(["chave inválida", invalida.status, registroInvalida?.erroCodigo, registroInvalida?.tentativas]);

  if (!somenteErros) {
    const chave = process.env.RESEND_API_KEY_REAL || lerChaveDoSecretManager();
    if (!chave) throw new Error("Chave da Resend não encontrada no Secret Manager (adicione uma versão a atualpet-resend-api-key).");
    process.env.RESEND_API_KEY = chave;
    process.env.EMAIL_DESTINATARIOS_PERMITIDOS = destinatario;
    definirProvedorEmail(criarProvedorResend(chave));
    const agora = new Date();
    const exemplo = "https://centralatualpet.com.br/exemplo#token=EXEMPLO-SEM-VALIDADE";
    const casos = [
      ["reset_senha", { nome: "Pessoa Teste", url: exemplo, minutos: 30 }],
      ["senha_redefinida", { nome: "Pessoa Teste", em: agora }],
      ["senha_alterada", { nome: "Pessoa Teste", em: agora }],
      ["verificacao_email", { nome: "Pessoa Teste", url: exemplo, horas: 48 }],
      ["confirmacao_novo_email", { nome: "Pessoa Teste", url: exemplo, horas: 24 }],
      ["aviso_alteracao_email", { nome: "Pessoa Teste", novoEmailMascarado: "no***@exemplo.com", urlCancelamento: exemplo }],
      ["confirmacao_email_antigo", { nome: "Pessoa Teste", novoEmailMascarado: "no***@exemplo.com", url: exemplo, urlCancelamento: exemplo, horas: 24 }],
      ["email_alterado", { nome: "Pessoa Teste", novoEmailMascarado: "no***@exemplo.com", em: agora }],
      ["alerta_seguranca", { nome: "Pessoa Teste", descricao: "A autenticação em dois fatores foi ativada (teste).", em: agora }],
      ["confirmacao_solicitacao_lgpd", { nome: "Pessoa Teste", url: exemplo, horas: 48 }],
      ["lgpd_solicitacao_aberta", { nome: "Pessoa Teste", protocolo: "LGPD-2026-TESTE", categoria: "Acesso aos dados pessoais", prazo: new Date(Date.now() + 15 * 864e5) }],
      ["lgpd_solicitacao_atualizada", { nome: "Pessoa Teste", protocolo: "LGPD-2026-TESTE", status: "Concluída", resposta: "Resposta de teste." }],
      ["encerramento_conta_solicitado", { nome: "Pessoa Teste", protocolo: "LGPD-2026-TESTE" }],
      ["conta_encerrada", { nome: "Pessoa Teste", protocolo: "LGPD-2026-TESTE", em: agora }],
      ["termos_atualizados", { nome: "Pessoa Teste", documentos: "Termos de Uso e Política de Privacidade", url: "https://centralatualpet.com.br/termos-de-uso" }],
    ];
    const lote = Date.now();
    // --modelos=reset_senha,alerta_seguranca limita os envios (economiza a franquia).
    const filtro = typeof args.modelos === "string" ? args.modelos.split(",").map((m) => m.trim()) : null;
    for (const [tipo, dados] of casos.filter(([tipo]) => !filtro || filtro.includes(tipo))) {
      const resultado = await enviarEmail({ tipo, para: destinatario, chaveIdempotencia: `teste-real/${lote}/${tipo}`, dados });
      resultados.push([tipo, resultado.status, resultado.erro || "", ""]);
    }
    // Idempotência: repetir a mesma chave não gera novo envio.
    const repetido = await enviarEmail({ tipo: "alerta_seguranca", para: destinatario, chaveIdempotencia: `teste-real/${lote}/alerta_seguranca`, dados: casos[8][1] });
    resultados.push(["repetição (idempotência)", repetido.duplicado ? "não reenviado" : repetido.status, "", ""]);
  }
} catch (error) {
  console.error(`Falha: ${error.message}`);
  process.exitCode = 1;
} finally {
  delete process.env.RESEND_API_KEY;
  for (const [caso, status, erro, tentativas] of resultados) console.log(`${caso.padEnd(32)} ${String(status).padEnd(16)} ${erro || ""} ${tentativas || ""}`);
  await mongoose.disconnect();
  await replSet.stop();
}
