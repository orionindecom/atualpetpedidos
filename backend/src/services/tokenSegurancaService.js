import { TokenSeguranca } from "../models/seguranca.js";
import { gerarTokenAleatorio, sha256, tokenFormatoValido } from "../utils/seguranca.js";

// Tokens de uso único enviados por e-mail. O valor só existe no link;
// o banco guarda o hash SHA-256 (256 bits de entropia dispensam hash lento).

const DIA_MS = 24 * 60 * 60 * 1000;

export const hashToken = (token) => sha256(`tok:${token}`);

/**
 * Emite um token. Com `invalidarAnteriores`, tokens pendentes do mesmo tipo e
 * usuário (ou referência) deixam de valer — só o último link funciona.
 */
export const emitirToken = async ({ tipo, usuarioId = null, referenciaId = null, validadeMs, dados, invalidarAnteriores = true }) => {
  if (invalidarAnteriores) {
    const filtro = usuarioId ? { usuarioId } : { referenciaId };
    await TokenSeguranca.updateMany(
      { ...filtro, tipo, usadoEm: null, invalidadoEm: null },
      { $set: { invalidadoEm: new Date() } }
    );
  }
  const token = gerarTokenAleatorio(32);
  const agora = Date.now();
  const expiraEm = new Date(agora + validadeMs);
  const registro = await TokenSeguranca.create({
    tipo,
    usuarioId,
    referenciaId,
    tokenHash: hashToken(token),
    dados,
    expiraEm,
    expurgarEm: new Date(expiraEm.getTime() + 7 * DIA_MS),
  });
  return { token, registro };
};

const filtroValido = (tipo, token) => ({
  tokenHash: hashToken(token),
  tipo: Array.isArray(tipo) ? { $in: tipo } : tipo,
  usadoEm: null,
  invalidadoEm: null,
  expiraEm: { $gt: new Date() },
});

// Consulta sem consumir (abrir a página do link nunca consome o token).
export const consultarToken = async (tipo, token) => {
  if (!tokenFormatoValido(token)) return null;
  return TokenSeguranca.findOne(filtroValido(tipo, token)).lean();
};

// Consumo atômico: em requisições simultâneas, apenas uma recebe o registro.
export const consumirToken = async (tipo, token) => {
  if (!tokenFormatoValido(token)) return null;
  return TokenSeguranca.findOneAndUpdate(
    filtroValido(tipo, token),
    { $set: { usadoEm: new Date() } },
    { returnDocument: "after", lean: true }
  );
};

export const invalidarTokensPorReferencia = (referenciaId, tipos) => TokenSeguranca.updateMany(
  { referenciaId, tipo: { $in: tipos }, usadoEm: null, invalidadoEm: null },
  { $set: { invalidadoEm: new Date() } }
);
