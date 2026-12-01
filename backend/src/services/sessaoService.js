import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { Sessao, TokenSeguranca } from "../models/seguranca.js";
import Usuario from "../models/Usuario.js";
import { contextoRequisicao } from "../utils/seguranca.js";

// Emissão de JWT vinculado a uma sessão revogável.

const DURACAO_PADRAO = "8h";
const DIA_MS = 24 * 60 * 60 * 1000;

export const getJwtSecret = () => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET ausente ou fraco");
  }
  return process.env.JWT_SECRET;
};

const assinarAcesso = (usuario, sessaoId) => jwt.sign(
  {
    id: usuario._id,
    tipo: usuario.tipo,
    tabelaPrecoId: usuario.tabelaPrecoId,
    tokenVersion: usuario.tokenVersion ?? 0,
    ...(sessaoId ? { sid: String(sessaoId) } : {}),
  },
  getJwtSecret(),
  { expiresIn: process.env.JWT_EXPIRES_IN || DURACAO_PADRAO, algorithm: "HS256" }
);

/**
 * Cria a sessão e devolve { token, sessaoId }. Se o banco não estiver
 * disponível (testes unitários com modelos simulados), emite o token sem sessão.
 */
export const iniciarSessao = async (usuario, req, { mfa = false } = {}) => {
  const tokenSemSessao = assinarAcesso(usuario, null);
  const { exp } = jwt.decode(tokenSemSessao);
  const expiraEm = new Date(exp * 1000);
  if (mongoose.connection.readyState !== 1) return { token: tokenSemSessao, sessaoId: null, expiraEm };
  const contexto = contextoRequisicao(req);
  const sessao = await Sessao.create({
    usuarioId: usuario._id,
    expiraEm,
    navegador: contexto.resumo.navegador,
    sistema: contexto.resumo.sistema,
    dispositivo: contexto.resumo.dispositivo,
    ip: contexto.ip,
    mfa,
    expurgarEm: new Date(expiraEm.getTime() + 30 * DIA_MS),
  });
  return { token: assinarAcesso(usuario, sessao._id), sessaoId: sessao._id, expiraEm };
};

export const revogarSessao = (usuarioId, sessaoId, motivo) => Sessao.updateOne(
  { _id: sessaoId, usuarioId, revogadaEm: null },
  { $set: { revogadaEm: new Date(), motivoRevogacao: motivo } }
);

export const revogarSessoes = (usuarioId, motivo, { exceto = null } = {}) => Sessao.updateMany(
  { usuarioId, revogadaEm: null, ...(exceto ? { _id: { $ne: exceto } } : {}) },
  { $set: { revogadaEm: new Date(), motivoRevogacao: motivo } }
);

/**
 * Revogação total: incrementa tokenVersion (invalida também tokens antigos,
 * emitidos antes do controle de sessões) e encerra todas as sessões.
 */
export const revogarTodasAsSessoes = async (usuarioId, motivo) => {
  await Usuario.updateOne({ _id: usuarioId }, { $inc: { tokenVersion: 1 } });
  await revogarSessoes(usuarioId, motivo);
};

// Invalida solicitações pendentes ligadas a credenciais (reset, alteração de e-mail).
export const invalidarTokensPendentes = (usuarioId, tipos) => TokenSeguranca.updateMany(
  { usuarioId, usadoEm: null, invalidadoEm: null, ...(tipos ? { tipo: { $in: tipos } } : {}) },
  { $set: { invalidadoEm: new Date() } }
);

export const listarSessoesAtivas = (usuarioId) => Sessao.find({
  usuarioId,
  revogadaEm: null,
  expiraEm: { $gt: new Date() },
})
  .sort({ ultimoUsoEm: -1 })
  .limit(50)
  .select("criadaEm ultimoUsoEm expiraEm navegador sistema dispositivo ip mfa")
  .lean();
