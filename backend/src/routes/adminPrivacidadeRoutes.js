import express from "express";
import mongoose from "mongoose";
import Usuario from "../models/Usuario.js";
import {
  AceiteDocumento,
  CATEGORIAS_SOLICITACAO,
  ConfiguracaoPrivacidade,
  Consentimento,
  DocumentoLegal,
  SolicitacaoTitular,
  STATUS_FINAIS_SOLICITACAO,
  STATUS_SOLICITACAO,
  TIPOS_DOCUMENTO,
} from "../models/privacidade.js";
import { EventoSeguranca } from "../models/seguranca.js";
import { proteger } from "../middlewares/authMiddleware.js";
import { exigirPermissao } from "../middlewares/permissionMiddleware.js";
import { adminLimiter, contaSensivelLimiter } from "../middlewares/rateLimitMiddleware.js";
import { METODOS_CONFIRMACAO_IDENTIDADE, contaPrivilegiada, erroConta, exigirReautenticacao, redefinirMfaPorAdministrador } from "../services/contaService.js";
import {
  atualizarConfiguracao,
  atualizarRascunho,
  criarRascunho,
  excluirRascunho,
  obterRequisitosAceite,
  publicarDocumento,
} from "../services/documentoLegalService.js";
import { enviarEmail, resumoEmails, usoNormalDisponivel } from "../services/email/emailService.js";
import { registrarEvento } from "../services/eventoSegurancaService.js";
import { atualizarSolicitacaoAdmin, executarEncerramento, previaEncerramento } from "../services/privacidadeService.js";
import { atualizarCategoria, bloquearRegistro, executarRetencao, relatorioRetencao } from "../services/retencaoService.js";
import { urlPublicaApp } from "../config/seguranca.js";
import { texto, tratar } from "../utils/respostas.js";
import { isValidObjectId, validateObjectIdParam } from "../utils/validation.js";
import { hasPermission } from "../utils/permissions.js";

// Módulo administrativo "Privacidade e LGPD" (permissão `privacidade`).

const router = express.Router();
router.use(proteger, exigirPermissao("privacidade"), adminLimiter);

const PERFIS = ["admin", "comercial", "vendedor", "marketing", "logistica", "cliente", "groomer"];
const STATUS_ABERTOS = Object.keys(STATUS_SOLICITACAO).filter((status) => !STATUS_FINAIS_SOLICITACAO.includes(status) && status !== "aguardando_confirmacao");
const paginacao = (req) => {
  const pagina = Math.max(Number.parseInt(req.query.pagina, 10) || 1, 1);
  const limite = Math.min(Math.max(Number.parseInt(req.query.limite, 10) || 25, 1), 100);
  return { pagina, limite, pular: (pagina - 1) * limite };
};
const csv = (valor) => {
  const textoCelula = String(valor ?? "");
  // Evita injeção de fórmulas em planilhas (CSV injection).
  const seguro = /^[=+\-@\t\r]/.test(textoCelula) ? `'${textoCelula}` : textoCelula;
  return `"${seguro.replace(/"/g, '""')}"`;
};

// Situação de aceite de um usuário frente aos documentos exigidos.
const filtroSituacao = (requisitos, situacao) => {
  const tipos = Object.entries(requisitos.documentos);
  if (!tipos.length) return null;
  const emDia = tipos.map(([tipo, info]) => ({ [`aceitesVigentes.${tipo}.ordem`]: { $gte: info.ordemMinima } }));
  if (situacao === "em_dia") return { $and: emDia };
  if (situacao === "nunca_aceitou") return { $and: tipos.map(([tipo]) => ({ [`aceitesVigentes.${tipo}`]: { $exists: false } })) };
  if (situacao === "desatualizado") {
    return {
      $or: tipos.map(([tipo, info]) => ({ [`aceitesVigentes.${tipo}.ordem`]: { $lt: info.ordemMinima } })),
    };
  }
  return { $nor: [{ $and: emDia }] };
};

// ---------------------------------------------------------------------------
router.get("/resumo", tratar(async (req, res) => {
  const requisitos = await obterRequisitosAceite();
  const baseUsuarios = { ativo: true, encerradaEm: null, tipo: { $in: requisitos.perfisExigidos.length ? requisitos.perfisExigidos : PERFIS } };
  const agora = new Date();
  const contar = (situacao) => {
    const filtro = filtroSituacao(requisitos, situacao);
    return filtro ? Usuario.countDocuments({ ...baseUsuarios, ...filtro }) : Promise.resolve(null);
  };
  const [ativos, emDia, pendentes, desatualizados, nuncaAceitaram, porStatus, vencidas, encerramentos, documentos, emails, eventos] = await Promise.all([
    Usuario.countDocuments(baseUsuarios),
    contar("em_dia"),
    contar("pendente"),
    contar("desatualizado"),
    contar("nunca_aceitou"),
    SolicitacaoTitular.aggregate([{ $group: { _id: "$status", total: { $sum: 1 } } }]),
    SolicitacaoTitular.countDocuments({ status: { $in: STATUS_ABERTOS }, prazoEm: { $lt: agora } }),
    SolicitacaoTitular.countDocuments({ categoria: "encerramento_conta", status: { $in: STATUS_ABERTOS } }),
    DocumentoLegal.find().sort({ tipo: 1, criadoEm: -1 }).select("tipo versao titulo status ordem publicadoEm vigenciaEm exigeNovoAceite").lean(),
    resumoEmails(),
    EventoSeguranca.find({ categoria: { $in: ["admin", "sistema"] } }).sort({ em: -1 }).limit(10).select("tipo categoria em atorId detalhes").lean(),
  ]);
  return res.json({
    configuracao: {
      aceiteObrigatorio: requisitos.aceiteObrigatorio,
      aceiteObrigatorioConfigurado: requisitos.aceiteObrigatorioConfigurado,
      perfisExigidos: requisitos.perfisExigidos,
      documentosExigidos: requisitos.documentos,
    },
    aceites: { usuariosAtivos: ativos, emDia, pendentes, desatualizados, nuncaAceitaram },
    solicitacoes: { porStatus: Object.fromEntries(porStatus.map((item) => [item._id, item.total])), vencidas, encerramentosEmAberto: encerramentos },
    documentos,
    emails: { uso: emails.uso, limites: emails.limites, habilitado: emails.habilitado, configurado: emails.configurado, ultimos30Dias: emails.ultimos30Dias },
    eventosRecentes: eventos,
  });
}));

// ---------------------------------------------------------------------------
// Aceites
router.get("/aceites/usuarios", tratar(async (req, res) => {
  const { pagina, limite, pular } = paginacao(req);
  const requisitos = await obterRequisitosAceite();
  const situacao = ["em_dia", "pendente", "desatualizado", "nunca_aceitou"].includes(req.query.situacao) ? req.query.situacao : "pendente";
  const filtroSit = filtroSituacao(requisitos, situacao) || {};
  const filtro = { ativo: true, encerradaEm: null, ...filtroSit };
  if (PERFIS.includes(req.query.tipo)) filtro.tipo = req.query.tipo;
  const busca = texto(req.query.busca, 80);
  if (busca) {
    const regex = new RegExp(busca.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filtro.$and = [...(filtro.$and || []), { $or: [{ nomeResponsavel: regex }, { email: regex }, { nomeFantasia: regex }] }];
  }
  const [total, usuarios] = await Promise.all([
    Usuario.countDocuments(filtro),
    Usuario.find(filtro).sort({ nomeResponsavel: 1, _id: 1 }).skip(pular).limit(limite)
      .select("nomeResponsavel nomeFantasia email tipo aceitesVigentes ultimoLogin").lean(),
  ]);
  return res.json({ total, pagina, limite, situacao, usuarios });
}));

router.get("/aceites/exportacao", tratar(async (req, res) => {
  const filtro = {};
  if (Object.hasOwn(TIPOS_DOCUMENTO, req.query.tipo)) filtro.tipoDocumento = req.query.tipo;
  const registros = await AceiteDocumento.find(filtro).sort({ registradoEm: 1 }).limit(50_000)
    .select("usuarioId tipoDocumento versao hashDocumento manifestacao origem registradoEm").lean();
  const linhas = [["usuario_id", "documento", "versao", "hash_documento", "manifestacao", "origem", "registrado_em_utc"].join(",")];
  for (const r of registros) {
    linhas.push([r.usuarioId, r.tipoDocumento, r.versao, r.hashDocumento, r.manifestacao, r.origem, new Date(r.registradoEm).toISOString()].map(csv).join(","));
  }
  await registrarEvento({ tipo: "auditoria_exportada", categoria: "admin", atorId: req.usuario._id, req, detalhes: { tipo: "aceites", registros: registros.length } });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="aceites-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.setHeader("Cache-Control", "no-store");
  return res.send(`﻿${linhas.join("\n")}`);
}));

router.get("/usuarios/:id/aceites", validateObjectIdParam(), tratar(async (req, res) => {
  const aceites = await AceiteDocumento.find({ usuarioId: req.params.id }).sort({ registradoEm: -1 })
    .select("tipoDocumento versao hashDocumento manifestacao origem registradoEm").lean();
  return res.json({ aceites });
}));

// ---------------------------------------------------------------------------
// Documentos legais
const validarVersao = (versao) => typeof versao === "string" && /^\d{1,3}(\.\d{1,3}){0,2}$/.test(versao.trim());

router.get("/documentos", tratar(async (req, res) => {
  const filtro = Object.hasOwn(TIPOS_DOCUMENTO, req.query.tipo) ? { tipo: req.query.tipo } : {};
  const documentos = await DocumentoLegal.find(filtro).sort({ tipo: 1, criadoEm: -1 })
    .select("tipo versao titulo status ordem hashConteudo resumoAlteracoes exigeNovoAceite criadoEm atualizadoEm publicadoEm vigenciaEm").lean();
  const contagens = await AceiteDocumento.aggregate([{ $group: { _id: "$documentoId", total: { $sum: 1 } } }]);
  const mapa = Object.fromEntries(contagens.map((item) => [String(item._id), item.total]));
  return res.json({
    tipos: Object.entries(TIPOS_DOCUMENTO).map(([tipo, meta]) => ({ tipo, ...meta })),
    documentos: documentos.map((doc) => ({ ...doc, manifestacoes: mapa[String(doc._id)] || 0 })),
  });
}));

router.get("/documentos/:id", validateObjectIdParam(), tratar(async (req, res) => {
  const documento = await DocumentoLegal.findById(req.params.id).lean();
  if (!documento) throw erroConta(404, "Documento não encontrado.");
  return res.json({ documento });
}));

router.post("/documentos", tratar(async (req, res) => {
  const { tipo, versao, titulo, conteudo, resumoAlteracoes, origem } = req.body || {};
  if (!Object.hasOwn(TIPOS_DOCUMENTO, tipo)) throw erroConta(400, "Tipo de documento inválido.");
  if (!validarVersao(versao)) throw erroConta(400, "Versão inválida. Use o formato 1.0 ou 1.0.1.");
  const documento = await criarRascunho({
    tipo,
    versao: versao.trim(),
    titulo: texto(titulo, 160),
    conteudo: typeof conteudo === "string" ? conteudo : undefined,
    resumoAlteracoes: texto(resumoAlteracoes, 2000),
    origem: ["minuta", "vigente"].includes(origem) ? origem : "manual",
    autorId: req.usuario._id,
  }).catch((error) => {
    if (error?.code === 11000) throw erroConta(409, "Já existe um documento deste tipo com esta versão.");
    throw error;
  });
  await registrarEvento({ tipo: "documento_legal_criado", categoria: "admin", atorId: req.usuario._id, req, detalhes: { tipo, versao } });
  return res.status(201).json({ documento });
}));

router.patch("/documentos/:id", validateObjectIdParam(), tratar(async (req, res) => {
  const campos = {};
  if (req.body?.titulo !== undefined) campos.titulo = texto(req.body.titulo, 160);
  if (typeof req.body?.conteudo === "string") campos.conteudo = req.body.conteudo.slice(0, 200_000);
  if (req.body?.resumoAlteracoes !== undefined) campos.resumoAlteracoes = texto(req.body.resumoAlteracoes, 2000);
  if (req.body?.versao !== undefined) {
    if (!validarVersao(req.body.versao)) throw erroConta(400, "Versão inválida.");
    campos.versao = req.body.versao.trim();
  }
  const documento = await atualizarRascunho(req.params.id, campos).catch((error) => {
    if (error?.code === 11000) throw erroConta(409, "Já existe um documento deste tipo com esta versão.");
    throw error;
  });
  if (!documento) throw erroConta(409, "Somente rascunhos podem ser editados. Crie uma nova versão.");
  return res.json({ documento });
}));

router.delete("/documentos/:id", validateObjectIdParam(), tratar(async (req, res) => {
  const resultado = await excluirRascunho(req.params.id);
  if (resultado.deletedCount !== 1) throw erroConta(409, "Somente rascunhos podem ser excluídos.");
  await registrarEvento({ tipo: "documento_legal_excluido", categoria: "admin", atorId: req.usuario._id, req, detalhes: { documentoId: req.params.id } });
  return res.json({ message: "Rascunho excluído." });
}));

router.post("/documentos/:id/publicar", validateObjectIdParam(), contaSensivelLimiter, tratar(async (req, res) => {
  if (req.body?.confirmacao !== "PUBLICAR") throw erroConta(400, "Digite PUBLICAR para confirmar.");
  await exigirReautenticacao(req.usuario._id, { senha: req.body?.senha, codigo: req.body?.codigo });
  const documento = await publicarDocumento({
    id: req.params.id,
    vigenciaEm: req.body?.vigenciaEm,
    exigeNovoAceite: req.body?.exigeNovoAceite === true,
    autorId: req.usuario._id,
  });
  await registrarEvento({ tipo: "documento_legal_publicado", categoria: "admin", atorId: req.usuario._id, req, detalhes: { tipo: documento.tipo, versao: documento.versao, ordem: documento.ordem, exigeNovoAceite: documento.exigeNovoAceite } });
  return res.json({ documento });
}));

// Comunica a atualização aos usuários pendentes, dentro da franquia não crítica do dia.
router.post("/documentos/comunicar", contaSensivelLimiter, tratar(async (req, res) => {
  const requisitos = await obterRequisitosAceite();
  const tipos = Object.keys(requisitos.documentos);
  if (!tipos.length) throw erroConta(409, "Não há documentos publicados que exijam manifestação.");
  const filtro = filtroSituacao(requisitos, "pendente");
  const disponivel = await usoNormalDisponivel();
  if (disponivel <= 0) throw erroConta(429, "A franquia de e-mails não críticos de hoje foi usada. Continue amanhã.");
  const chaveVersao = tipos.map((tipo) => `${tipo}-${requisitos.documentos[tipo].vigente.versao}`).join("_");
  const titulos = tipos.map((tipo) => TIPOS_DOCUMENTO[tipo].titulo).join(" e ");
  const usuarios = await Usuario.find({ ativo: true, encerradaEm: null, tipo: { $in: requisitos.perfisExigidos.length ? requisitos.perfisExigidos : PERFIS }, ...filtro })
    .sort({ _id: 1 }).select("email nomeResponsavel").lean();
  let enviados = 0;
  let jaComunicados = 0;
  let bloqueados = 0;
  for (const usuario of usuarios) {
    if (enviados >= disponivel) break;
    const resultado = await enviarEmail({
      tipo: "termos_atualizados",
      para: usuario.email,
      usuarioId: usuario._id,
      chaveIdempotencia: `termos/${chaveVersao}/${usuario._id}`,
      dados: { nome: usuario.nomeResponsavel, documentos: titulos, url: `${urlPublicaApp()}/termos-de-uso` },
    });
    if (resultado.duplicado) jaComunicados += 1;
    else if (resultado.status === "enviado") enviados += 1;
    else if (resultado.status === "bloqueado_cota") { bloqueados += 1; break; }
  }
  await registrarEvento({ tipo: "comunicacao_termos_enviada", categoria: "admin", atorId: req.usuario._id, req, detalhes: { enviados, jaComunicados, bloqueados, pendentes: usuarios.length } });
  return res.json({ enviados, jaComunicados, restantes: Math.max(usuarios.length - enviados - jaComunicados, 0), limiteDisponivelHoje: disponivel });
}));

// ---------------------------------------------------------------------------
// Configuração do aceite obrigatório
router.get("/configuracao", tratar(async (req, res) => {
  const config = await ConfiguracaoPrivacidade.findById("privacidade").lean();
  const requisitos = await obterRequisitosAceite();
  return res.json({
    configuracao: config || { aceiteObrigatorio: false, perfisExigidos: PERFIS },
    efetivo: requisitos.aceiteObrigatorio,
    documentosExigidos: requisitos.documentos,
    perfis: PERFIS,
  });
}));

router.put("/configuracao", contaSensivelLimiter, tratar(async (req, res) => {
  const { aceiteObrigatorio, perfisExigidos } = req.body || {};
  if (typeof aceiteObrigatorio !== "boolean") throw erroConta(400, "Informe se o aceite é obrigatório.");
  if (!Array.isArray(perfisExigidos) || perfisExigidos.some((perfil) => !PERFIS.includes(perfil))) throw erroConta(400, "Perfis inválidos.");
  await exigirReautenticacao(req.usuario._id, { senha: req.body?.senha, codigo: req.body?.codigo });
  if (aceiteObrigatorio) {
    const requisitos = await obterRequisitosAceite();
    if (!requisitos.documentos.termos_uso || !requisitos.documentos.politica_privacidade) {
      throw erroConta(409, "Publique os Termos de Uso e a Política de Privacidade antes de ativar o aceite obrigatório.");
    }
  }
  const config = await atualizarConfiguracao({ aceiteObrigatorio, perfisExigidos: [...new Set(perfisExigidos)], autorId: req.usuario._id });
  await registrarEvento({ tipo: "configuracao_privacidade_alterada", categoria: "admin", atorId: req.usuario._id, req, detalhes: { aceiteObrigatorio, perfisExigidos: perfisExigidos.join(",") } });
  return res.json({ configuracao: config });
}));

// ---------------------------------------------------------------------------
// Solicitações dos titulares
router.get("/solicitacoes", tratar(async (req, res) => {
  const { pagina, limite, pular } = paginacao(req);
  const filtro = {};
  // Filtros aceitam só valores conhecidos; qualquer outro valor é recusado (400),
  // em vez de cair silenciosamente no filtro padrão.
  const { status, categoria } = req.query;
  if (status !== undefined && status !== "" && status !== "abertas" && !Object.hasOwn(STATUS_SOLICITACAO, status)) {
    throw erroConta(400, "Situação inválida.");
  }
  if (categoria !== undefined && categoria !== "" && !Object.hasOwn(CATEGORIAS_SOLICITACAO, categoria)) {
    throw erroConta(400, "Categoria inválida.");
  }
  if (Object.hasOwn(STATUS_SOLICITACAO, status)) filtro.status = status;
  else if (status === "abertas") filtro.status = { $in: STATUS_ABERTOS };
  else filtro.status = { $ne: "aguardando_confirmacao" };
  if (Object.hasOwn(CATEGORIAS_SOLICITACAO, categoria)) filtro.categoria = categoria;
  if (req.query.vencidas === "true") {
    filtro.prazoEm = { $lt: new Date() };
    filtro.status = { $in: STATUS_ABERTOS };
  }
  const protocolo = texto(req.query.protocolo, 30);
  if (protocolo) filtro.protocolo = protocolo.toUpperCase();
  const [total, solicitacoes] = await Promise.all([
    SolicitacaoTitular.countDocuments(filtro),
    SolicitacaoTitular.find(filtro).sort({ prazoEm: 1, criadaEm: -1 }).skip(pular).limit(limite)
      .select("protocolo origem categoria status abertaEm prazoEm prazoTipo responsavelId solicitante.nome solicitante.relacao identidadeVerificada criadaEm encerradaEm")
      .lean(),
  ]);
  return res.json({ total, pagina, limite, solicitacoes, categorias: CATEGORIAS_SOLICITACAO, status: STATUS_SOLICITACAO });
}));

router.get("/solicitacoes/:id", validateObjectIdParam(), tratar(async (req, res) => {
  const solicitacao = await SolicitacaoTitular.findById(req.params.id).lean();
  if (!solicitacao) throw erroConta(404, "Solicitação não encontrada.");
  return res.json({ solicitacao, categorias: CATEGORIAS_SOLICITACAO, status: STATUS_SOLICITACAO });
}));

router.patch("/solicitacoes/:id", validateObjectIdParam(), tratar(async (req, res) => {
  const { status, responsavelId, nota, resposta, notificarTitular } = req.body || {};
  if (responsavelId && !isValidObjectId(responsavelId)) throw erroConta(400, "Responsável inválido.");
  if (responsavelId) {
    const responsavel = await Usuario.findById(responsavelId).select("tipo ativo permissoes").lean();
    if (!responsavel?.ativo || !hasPermission(responsavel, "privacidade")) throw erroConta(400, "O responsável precisa ter acesso ao módulo de privacidade.");
  }
  const solicitacao = await atualizarSolicitacaoAdmin({
    id: req.params.id,
    adminId: req.usuario._id,
    status: typeof status === "string" ? status : undefined,
    responsavelId,
    nota,
    resposta,
    notificarTitular: notificarTitular === true,
    req,
  });
  return res.json({ solicitacao });
}));

router.get("/solicitacoes/:id/encerramento/previa", validateObjectIdParam(), tratar(async (req, res) => {
  const solicitacao = await SolicitacaoTitular.findById(req.params.id).select("categoria usuarioId").lean();
  if (!solicitacao || solicitacao.categoria !== "encerramento_conta") throw erroConta(404, "Solicitação de encerramento não encontrada.");
  return res.json({ previa: await previaEncerramento(solicitacao.usuarioId) });
}));

router.post("/solicitacoes/:id/encerramento", validateObjectIdParam(), contaSensivelLimiter, tratar(async (req, res) => {
  if (req.body?.confirmacao !== "ENCERRAR CONTA") throw erroConta(400, "Digite ENCERRAR CONTA para confirmar.");
  await exigirReautenticacao(req.usuario._id, { senha: req.body?.senha, codigo: req.body?.codigo });
  const resultado = await executarEncerramento({ solicitacaoId: req.params.id, adminId: req.usuario._id, req });
  return res.json({ message: "Conta encerrada.", ...resultado });
}));

// ---------------------------------------------------------------------------
// Consentimentos, eventos e e-mails
router.get("/consentimentos", tratar(async (req, res) => {
  const ultimos = await Consentimento.aggregate([
    { $sort: { registradoEm: -1 } },
    { $group: { _id: { usuarioId: "$usuarioId", finalidade: "$finalidade" }, concedido: { $first: "$concedido" } } },
    { $group: { _id: { finalidade: "$_id.finalidade", concedido: "$concedido" }, total: { $sum: 1 } } },
  ]);
  const historico = await Consentimento.find().sort({ registradoEm: -1 }).limit(100).select("usuarioId finalidade concedido origem registradoEm").lean();
  return res.json({ situacaoAtual: ultimos.map((item) => ({ ...item._id, total: item.total })), historico });
}));

router.get("/eventos", tratar(async (req, res) => {
  const { pagina, limite, pular } = paginacao(req);
  const filtro = {};
  if (["admin", "sistema", "conta"].includes(req.query.categoria)) filtro.categoria = req.query.categoria;
  if (req.query.usuarioId && isValidObjectId(req.query.usuarioId)) filtro.usuarioId = new mongoose.Types.ObjectId(req.query.usuarioId);
  const [total, eventos] = await Promise.all([
    EventoSeguranca.countDocuments(filtro),
    EventoSeguranca.find(filtro).sort({ em: -1 }).skip(pular).limit(limite).select("tipo categoria usuarioId atorId em dispositivo detalhes").lean(),
  ]);
  return res.json({ total, pagina, limite, eventos });
}));

router.get("/emails", tratar(async (req, res) => res.json(await resumoEmails())));


// ---------------------------------------------------------------------------
// Recuperação administrativa de 2FA (exige também a permissão `usuarios`).
const escaparRegex = (valor) => valor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

router.get("/usuarios", exigirPermissao("usuarios"), tratar(async (req, res) => {
  const busca = texto(req.query.busca, 80);
  if (busca.length < 3) return res.json({ usuarios: [], metodos: METODOS_CONFIRMACAO_IDENTIDADE });
  const regex = new RegExp(escaparRegex(busca), "i");
  const usuarios = await Usuario.find({ encerradaEm: null, $or: [{ nomeResponsavel: regex }, { email: regex }, { nomeFantasia: regex }] })
    .sort({ nomeResponsavel: 1 }).limit(20)
    .select("nomeResponsavel nomeFantasia email tipo ativo permissoes mfa.ativo mfa.ativadoEm").lean();
  return res.json({
    usuarios: usuarios.map((u) => ({
      _id: u._id, nomeResponsavel: u.nomeResponsavel, nomeFantasia: u.nomeFantasia, email: u.email, tipo: u.tipo, ativo: u.ativo,
      mfaAtivo: Boolean(u.mfa?.ativo), mfaAtivadoEm: u.mfa?.ativadoEm || null, privilegiada: contaPrivilegiada(u),
    })),
    metodos: METODOS_CONFIRMACAO_IDENTIDADE,
  });
}));

router.post("/usuarios/:id/2fa/redefinir", validateObjectIdParam(), exigirPermissao("usuarios"), contaSensivelLimiter, tratar(async (req, res) => {
  const motivo = texto(req.body?.motivo, 300);
  if (motivo.length < 20) throw erroConta(400, "Descreva o pedido do titular e a confirmação de identidade (mínimo 20 caracteres).");
  if (req.body?.confirmacao !== "REDEFINIR 2FA") throw erroConta(400, "Digite REDEFINIR 2FA para confirmar.");
  await exigirReautenticacao(req.usuario._id, { senha: req.body?.senha, codigo: req.body?.codigo });
  await redefinirMfaPorAdministrador({ adminId: req.usuario._id, alvoId: req.params.id, motivo, metodo: req.body?.metodo, req });
  return res.json({ message: "2FA removido, códigos de recuperação invalidados e sessões encerradas. O titular foi avisado por e-mail." });
}));

// ---------------------------------------------------------------------------
// Retenção e descarte (simulação por padrão; execução real bloqueada por ambiente).
router.get("/retencao", tratar(async (req, res) => res.json(await relatorioRetencao())));

router.put("/retencao/:categoria", contaSensivelLimiter, tratar(async (req, res) => {
  await exigirReautenticacao(req.usuario._id, { senha: req.body?.senha, codigo: req.body?.codigo });
  const prazo = req.body?.prazoDias === null || req.body?.prazoDias === "" ? null : Number(req.body?.prazoDias);
  const valor = await atualizarCategoria({
    categoria: req.params.categoria,
    prazoDias: prazo,
    validadoJuridicamente: req.body?.validadoJuridicamente === true,
    observacao: req.body?.observacao,
    autorId: req.usuario._id,
  });
  await registrarEvento({ tipo: "retencao_configurada", categoria: "admin", atorId: req.usuario._id, req, detalhes: { categoriaRetencao: req.params.categoria, prazoDias: valor.prazoDias, validadoJuridicamente: valor.validadoJuridicamente } });
  return res.json({ categoria: req.params.categoria, ...valor });
}));

router.post("/retencao/:categoria/simular", tratar(async (req, res) => (
  res.json(await executarRetencao({ categoria: req.params.categoria, dryRun: true, atorId: req.usuario._id, req }))
)));

router.post("/retencao/:categoria/executar", contaSensivelLimiter, tratar(async (req, res) => {
  if (req.body?.confirmacao !== "DESCARTAR") throw erroConta(400, "Digite DESCARTAR para confirmar.");
  await exigirReautenticacao(req.usuario._id, { senha: req.body?.senha, codigo: req.body?.codigo });
  return res.json(await executarRetencao({ categoria: req.params.categoria, dryRun: false, limite: req.body?.limite, atorId: req.usuario._id, req }));
}));

router.post("/retencao/:categoria/bloqueios", tratar(async (req, res) => {
  const bloqueio = await bloquearRegistro({ categoria: req.params.categoria, documentoId: req.body?.documentoId, motivo: req.body?.motivo, autorId: req.usuario._id, req });
  return res.status(201).json({ bloqueio: { _id: bloqueio._id, categoria: bloqueio.categoria, criadoEm: bloqueio.criadoEm } });
}));

export default router;
