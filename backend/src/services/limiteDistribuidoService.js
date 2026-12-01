import mongoose from "mongoose";
import { ContadorUso } from "../models/seguranca.js";
import { limitesDesativadosParaVarredura } from "../utils/limitesHomologacao.js";

// Limites de uso compartilhados entre instâncias (janela fixa em MongoDB).
// Complementa o limitador em memória já existente, que vale por instância.

const bancoDisponivel = () => mongoose.connection.readyState === 1;

const incrementar = async (_id, expiraEm) => {
  try {
    return await ContadorUso.findOneAndUpdate(
      { _id },
      { $inc: { count: 1 }, $setOnInsert: { expiraEm } },
      { upsert: true, returnDocument: "after", lean: true }
    );
  } catch (error) {
    // Duas inserções simultâneas da mesma chave: a segunda repete como atualização.
    if (error?.code === 11000) {
      return ContadorUso.findOneAndUpdate({ _id }, { $inc: { count: 1 } }, { returnDocument: "after", lean: true });
    }
    throw error;
  }
};

/**
 * Consome uma unidade do limite `chave` na janela atual.
 * Retorna { permitido, restante, retryAfterSegundos }.
 * Sem banco disponível, não bloqueia (o limitador em memória continua ativo).
 */
export const consumirLimite = async (chave, { max, janelaMs }) => {
  if (limitesDesativadosParaVarredura()) return { permitido: true, restante: max, retryAfterSegundos: 0 };
  if (!bancoDisponivel()) return { permitido: true, restante: max, retryAfterSegundos: 0, indisponivel: true };
  const agora = Date.now();
  const inicio = Math.floor(agora / janelaMs) * janelaMs;
  const fim = inicio + janelaMs;
  const doc = await incrementar(`lim:${chave}:${inicio}`, new Date(fim + 60_000));
  const contagem = doc?.count ?? 1;
  return {
    permitido: contagem <= max,
    restante: Math.max(max - contagem, 0),
    retryAfterSegundos: Math.max(Math.ceil((fim - agora) / 1000), 1),
  };
};

// Incrementa somente se o valor atual estiver abaixo do limite (franquias).
export const incrementarSeAbaixo = async (_id, limite, expiraEm) => {
  try {
    return await ContadorUso.findOneAndUpdate(
      { _id, count: { $lt: limite } },
      { $inc: { count: 1 }, $setOnInsert: { expiraEm } },
      { upsert: true, returnDocument: "after", lean: true }
    );
  } catch (error) {
    // O documento existe e já atingiu o limite: o upsert colide com o _id.
    if (error?.code === 11000) return null;
    throw error;
  }
};

export const decrementar = (_id) => ContadorUso.updateOne({ _id, count: { $gt: 0 } }, { $inc: { count: -1 } });

export const lerContador = async (_id) => (await ContadorUso.findById(_id).lean())?.count ?? 0;

/**
 * Middleware de limite distribuído. `chave(req)` devolve a chave ou null (sem limite).
 */
export const limiteDistribuido = ({ prefixo, max, janelaMs, chave, mensagem }) => async (req, res, next) => {
  try {
    const valor = chave(req);
    if (!valor) return next();
    const resultado = await consumirLimite(`${prefixo}:${valor}`, { max, janelaMs });
    if (!resultado.permitido) {
      res.setHeader("Retry-After", String(resultado.retryAfterSegundos));
      return res.status(429).json({ message: mensagem || "Muitas tentativas. Aguarde e tente novamente." });
    }
    return next();
  } catch {
    // Falha do contador não impede o fluxo; o limite por instância continua valendo.
    return next();
  }
};
