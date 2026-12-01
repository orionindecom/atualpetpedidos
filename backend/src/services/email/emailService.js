import mongoose from "mongoose";
import { configEmail, emProducao } from "../../config/seguranca.js";
import { ContadorUso, EmailEnvio } from "../../models/seguranca.js";
import { esperar, hashEmail, mascararEmail, normalizarEmail } from "../../utils/seguranca.js";
import { decrementar, incrementarSeAbaixo, lerContador, consumirLimite } from "../limiteDistribuidoService.js";
import { registrarEvento } from "../eventoSegurancaService.js";
import { criarProvedorResend } from "./provedores.js";
import { PRIORIDADE_TEMPLATE, anexosLayout, renderizarTemplate } from "./templates.js";

// Serviço central de e-mails transacionais.
// - Um único ponto de envio (controllers nunca chamam a Resend diretamente).
// - Idempotência local (índice único) e no provedor (Idempotency-Key, 24h).
// - Franquia diária/mensal controlada no MongoDB (vale para todas as instâncias),
//   com reserva para e-mails críticos de segurança.
// - Retentativas limitadas apenas para erros transitórios, com tempo limite.
// - Fora de produção, só envia para destinatários permitidos.

let provedorSubstituto = null;
let provedorResendCache = null;

// Testes e homologação injetam um provedor (ex.: memória). null restaura o padrão.
export const definirProvedorEmail = (provedor) => {
  provedorSubstituto = provedor;
};

const obterProvedor = (config) => {
  if (provedorSubstituto) return provedorSubstituto;
  if (!provedorResendCache || provedorResendCache.chave !== config.apiKey) {
    provedorResendCache = { chave: config.apiKey, provedor: criarProvedorResend(config.apiKey) };
  }
  return provedorResendCache.provedor;
};

const diaUtc = (data = new Date()) => data.toISOString().slice(0, 10);
const mesUtc = (data = new Date()) => data.toISOString().slice(0, 7);
const fimDoDiaUtc = (data = new Date()) => new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), data.getUTCDate() + 1));
const fimDoMesUtc = (data = new Date()) => new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth() + 1, 1));
const DIA_MS = 24 * 60 * 60 * 1000;

export const chavesCota = (data = new Date()) => ({
  dia: `email:cota:dia:${diaUtc(data)}`,
  mes: `email:cota:mes:${mesUtc(data)}`,
});

const limitesPorPrioridade = (config, prioridade) => {
  if (prioridade === "critica") return { dia: config.limiteDiario, mes: config.limiteMensal };
  const fator = 1 - config.reservaCriticaPercentual / 100;
  return {
    dia: Math.max(Math.floor(config.limiteDiario * fator), 0),
    mes: Math.max(Math.floor(config.limiteMensal * fator), 0),
  };
};

// Reserva uma unidade da franquia (dia e mês, horário UTC como a Resend).
const reservarCota = async (config, prioridade) => {
  const agora = new Date();
  const chaves = chavesCota(agora);
  const limites = limitesPorPrioridade(config, prioridade);
  const dia = await incrementarSeAbaixo(chaves.dia, limites.dia, new Date(fimDoDiaUtc(agora).getTime() + 2 * DIA_MS));
  if (!dia) return { reservado: false, motivo: "diaria" };
  const mes = await incrementarSeAbaixo(chaves.mes, limites.mes, new Date(fimDoMesUtc(agora).getTime() + 35 * DIA_MS));
  if (!mes) {
    await decrementar(chaves.dia);
    return { reservado: false, motivo: "mensal" };
  }
  return { reservado: true, chaves, contagemDia: dia.count, contagemMes: mes.count };
};

const saturarCota = async (config, codigo) => {
  const agora = new Date();
  const chaves = chavesCota(agora);
  if (codigo === "monthly_quota_exceeded") {
    await ContadorUso.updateOne({ _id: chaves.mes }, { $max: { count: config.limiteMensal }, $setOnInsert: { expiraEm: new Date(fimDoMesUtc(agora).getTime() + 35 * DIA_MS) } }, { upsert: true });
  } else {
    await ContadorUso.updateOne({ _id: chaves.dia }, { $max: { count: config.limiteDiario }, $setOnInsert: { expiraEm: new Date(fimDoDiaUtc(agora).getTime() + 2 * DIA_MS) } }, { upsert: true });
  }
};

// Envios que ficaram "pendente" por interrupção da instância (ex.: Cloud Run
// encerrado no meio do envio). O conteúdo não é guardado (contém links com
// token), então não há reenvio automático: o usuário pede de novo.
export const marcarEnviosInterrompidos = (minutos = 15) => EmailEnvio.updateMany(
  { status: "pendente", criadoEm: { $lt: new Date(Date.now() - minutos * 60 * 1000) } },
  { $set: { status: "falhou", erroCodigo: "interrompido", atualizadoEm: new Date() } }
);

const liberarCota = async (chaves) => {
  if (!chaves) return;
  await Promise.allSettled([decrementar(chaves.dia), decrementar(chaves.mes)]);
};

// Alerta administrativo (uma vez por dia/mês) ao atingir o percentual configurado.
const verificarAlertaCota = async (config, reserva) => {
  const limiteAlertaDia = Math.ceil(config.limiteDiario * config.alertaPercentual / 100);
  const limiteAlertaMes = Math.ceil(config.limiteMensal * config.alertaPercentual / 100);
  const alertas = [];
  if (reserva.contagemDia >= limiteAlertaDia) alertas.push(["dia", reserva.contagemDia, config.limiteDiario]);
  if (reserva.contagemMes >= limiteAlertaMes) alertas.push(["mes", reserva.contagemMes, config.limiteMensal]);
  for (const [periodo, uso, limite] of alertas) {
    const chave = periodo === "dia" ? reserva.chaves.dia : reserva.chaves.mes;
    const primeiro = await consumirLimite(`alerta:${chave}`, { max: 1, janelaMs: 31 * DIA_MS });
    if (primeiro.permitido) {
      await registrarEvento({ tipo: "email_cota_alerta", categoria: "sistema", detalhes: { periodo, uso, limite } });
    }
  }
};

const destinatarioPermitidoNoAmbiente = (config, email) => {
  if (emProducao()) return true;
  const dominio = `@${email.split("@")[1] || ""}`;
  return config.destinatariosPermitidos.some((item) => item === email || item === dominio);
};

const comTempoLimite = (promessa, ms) => {
  let temporizador;
  const limite = new Promise((_, reject) => {
    temporizador = setTimeout(() => {
      const erro = new Error("Tempo limite do provedor de e-mail");
      erro.codigo = "tempo_esgotado";
      erro.transitorio = true;
      reject(erro);
    }, ms);
  });
  return Promise.race([promessa, limite]).finally(() => clearTimeout(temporizador));
};

const atualizarEnvio = (id, campos) => EmailEnvio.updateOne(
  { _id: id },
  { $set: { ...campos, atualizadoEm: new Date() } }
);

/**
 * Envia um e-mail transacional.
 * @returns {Promise<{status: string, id?: string, duplicado?: boolean}>}
 * Nunca lança erro para o chamador: falhas ficam registradas em EmailEnvio.
 */
export const enviarEmail = async ({ tipo, para, dados, usuarioId = null, chaveIdempotencia }) => {
  const config = configEmail();
  const destinatario = normalizarEmail(para);
  const prioridade = PRIORIDADE_TEMPLATE[tipo] || "normal";

  if (!destinatario || !chaveIdempotencia) return { status: "falhou", erro: "parametros_invalidos" };
  if (mongoose.connection.readyState !== 1) return { status: "falhou", erro: "banco_indisponivel" };

  let registro;
  try {
    registro = await EmailEnvio.create({
      chaveIdempotencia: String(chaveIdempotencia).slice(0, 256),
      tipo,
      prioridade,
      usuarioId,
      destinatarioHash: hashEmail(destinatario),
      destinatarioMascarado: mascararEmail(destinatario),
      status: "pendente",
    });
  } catch (error) {
    if (error?.code === 11000) {
      const existente = await EmailEnvio.findOne({ chaveIdempotencia }).select("status").lean();
      return { status: existente?.status || "pendente", duplicado: true };
    }
    return { status: "falhou", erro: "registro" };
  }

  if (!config.habilitado) {
    await atualizarEnvio(registro._id, { status: "desativado" });
    return { status: "desativado", id: String(registro._id) };
  }

  if (!provedorSubstituto && (!config.apiKey || !config.remetente)) {
    await atualizarEnvio(registro._id, { status: "falhou", erroCodigo: "configuracao_ausente" });
    return { status: "falhou", erro: "configuracao_ausente" };
  }

  if (!provedorSubstituto && !destinatarioPermitidoNoAmbiente(config, destinatario)) {
    await atualizarEnvio(registro._id, { status: "ignorado_ambiente" });
    return { status: "ignorado_ambiente", id: String(registro._id) };
  }

  let conteudo;
  try {
    conteudo = renderizarTemplate(tipo, dados);
  } catch {
    await atualizarEnvio(registro._id, { status: "falhou", erroCodigo: "template_invalido" });
    return { status: "falhou", erro: "template_invalido" };
  }

  const reserva = await reservarCota(config, prioridade).catch(() => ({ reservado: false, motivo: "contador_indisponivel" }));
  if (!reserva.reservado) {
    await atualizarEnvio(registro._id, { status: "bloqueado_cota", erroCodigo: `cota_${reserva.motivo}` });
    await registrarEvento({ tipo: "email_cota_alerta", categoria: "sistema", detalhes: { bloqueado: true, motivo: reserva.motivo, tipoEmail: tipo } });
    return { status: "bloqueado_cota" };
  }
  verificarAlertaCota(config, reserva).catch(() => {});

  const provedor = obterProvedor(config);
  let ultimoErro = null;
  let tentativasFeitas = 0;
  for (let tentativa = 1; tentativa <= config.maxTentativas; tentativa += 1) {
    tentativasFeitas = tentativa;
    try {
      const resultado = await comTempoLimite(provedor.enviar({
        de: config.remetente || "Central Atual Pet <no-reply@localhost>",
        para: destinatario,
        responderPara: config.responderPara || undefined,
        assunto: conteudo.assunto,
        html: conteudo.html,
        texto: conteudo.texto,
        chaveIdempotencia: registro.chaveIdempotencia,
        tags: [{ name: "categoria", value: tipo.replace(/[^a-zA-Z0-9_-]/g, "_") }],
        anexos: anexosLayout(),
      }), config.timeoutMs);
      await atualizarEnvio(registro._id, {
        status: "enviado",
        tentativas: tentativa,
        provedor: provedor.nome,
        provedorMensagemId: resultado?.id ? String(resultado.id).slice(0, 120) : undefined,
        enviadoEm: new Date(),
        erroCodigo: undefined,
      });
      return { status: "enviado", id: String(registro._id) };
    } catch (erro) {
      ultimoErro = erro;
      if (erro?.cota) break;
      if (!erro?.transitorio || tentativa === config.maxTentativas) break;
      await esperar(Math.min(400 * 3 ** (tentativa - 1), 4000));
    }
  }

  const codigo = String(ultimoErro?.codigo || "erro_desconhecido").slice(0, 80);
  const status = ultimoErro?.cota ? "bloqueado_cota" : "falhou";
  // Mensagem não aceita pelo provedor não consome a franquia.
  if (!ultimoErro?.transitorio || ultimoErro?.cota) await liberarCota(reserva.chaves);
  // A Resend informou franquia esgotada (ex.: envios feitos fora da Central): o
  // contador local passa a refletir o limite e novas tentativas param até virar o período.
  if (ultimoErro?.cota) await saturarCota(config, ultimoErro.codigo).catch(() => {});
  await atualizarEnvio(registro._id, { status, erroCodigo: codigo, tentativas: tentativasFeitas, provedor: provedor.nome });
  await registrarEvento({ tipo: "email_falha", categoria: "sistema", usuarioId, detalhes: { tipoEmail: tipo, erro: codigo } });
  return { status, erro: codigo };
};

// Painel administrativo: uso da franquia e últimos envios (sem destinatários completos).
export const resumoEmails = async () => {
  const config = configEmail();
  await marcarEnviosInterrompidos().catch(() => {});
  const chaves = chavesCota();
  const [usoDia, usoMes, porStatus, recentes] = await Promise.all([
    lerContador(chaves.dia),
    lerContador(chaves.mes),
    EmailEnvio.aggregate([
      { $match: { criadoEm: { $gte: new Date(Date.now() - 30 * DIA_MS) } } },
      { $group: { _id: "$status", total: { $sum: 1 } } },
    ]),
    EmailEnvio.find().sort({ criadoEm: -1 }).limit(50)
      .select("tipo prioridade status destinatarioMascarado tentativas erroCodigo criadoEm enviadoEm")
      .lean(),
  ]);
  return {
    habilitado: config.habilitado,
    configurado: Boolean(config.apiKey && config.remetente),
    ambienteRestrito: !emProducao(),
    limites: {
      diario: config.limiteDiario,
      mensal: config.limiteMensal,
      reservaCriticaPercentual: config.reservaCriticaPercentual,
      alertaPercentual: config.alertaPercentual,
    },
    uso: { dia: usoDia, mes: usoMes },
    ultimos30Dias: Object.fromEntries(porStatus.map((item) => [item._id, item.total])),
    recentes,
  };
};

export const usoNormalDisponivel = async () => {
  const config = configEmail();
  const chaves = chavesCota();
  const limites = limitesPorPrioridade(config, "normal");
  const [dia, mes] = await Promise.all([lerContador(chaves.dia), lerContador(chaves.mes)]);
  return Math.max(Math.min(limites.dia - dia, limites.mes - mes), 0);
};
