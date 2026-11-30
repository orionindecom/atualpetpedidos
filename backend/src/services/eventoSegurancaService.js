import mongoose from "mongoose";
import { EventoSeguranca } from "../models/seguranca.js";
import { contextoRequisicao } from "../utils/seguranca.js";

const CAMPOS_PROIBIDOS = /senha|token|segredo|secret|codigo|hash|apikey|authorization/i;

// Remove qualquer campo potencialmente sensível antes de registrar.
const limparDetalhes = (detalhes) => {
  if (!detalhes || typeof detalhes !== "object") return undefined;
  const resultado = {};
  for (const [chave, valor] of Object.entries(detalhes)) {
    if (CAMPOS_PROIBIDOS.test(chave)) continue;
    if (valor === undefined) continue;
    if (valor && typeof valor === "object" && !(valor instanceof Date) && !mongoose.isValidObjectId(valor)) {
      resultado[chave] = limparDetalhes(valor);
    } else {
      resultado[chave] = typeof valor === "string" ? valor.slice(0, 300) : valor;
    }
  }
  return resultado;
};

/**
 * Registra um evento de segurança. Nunca interrompe o fluxo principal:
 * falhas de gravação são ignoradas (o evento é complementar).
 */
export const registrarEvento = async ({ tipo, usuarioId = null, atorId = null, categoria = "conta", req = null, detalhes }) => {
  if (mongoose.connection.readyState !== 1) return null;
  try {
    const contexto = req ? contextoRequisicao(req) : {};
    return await EventoSeguranca.create({
      tipo,
      categoria,
      usuarioId,
      atorId,
      ip: contexto.ip,
      dispositivo: contexto.dispositivo,
      detalhes: limparDetalhes(detalhes),
    });
  } catch {
    return null;
  }
};

export const listarEventosDoUsuario = (usuarioId, limite = 50) => EventoSeguranca.find({ usuarioId })
  .sort({ em: -1 })
  .limit(Math.min(Math.max(limite, 1), 100))
  .select("tipo categoria em ip dispositivo detalhes atorId")
  .lean();
