import bcrypt from "bcryptjs";
import crypto from "node:crypto";

// Hash de senhas sem truncamento silencioso.
//
// O bcrypt considera somente os primeiros 72 bytes da senha. Para senhas de até
// 72 bytes (UTF-8) o hash continua sendo o bcrypt padrão, compatível com as
// versões anteriores da Central (rollback seguro). Senhas maiores (frases longas
// ou com acentos/emoji) recebem antes um SHA-256 em base64 (44 bytes, sem bytes
// nulos) e são gravadas com o prefixo abaixo — assim nenhum caractere é ignorado.
// Ver OWASP Password Storage Cheat Sheet (pré-hash para bcrypt).

export const PREFIXO_PRE_HASH = "bcrypt-sha256$v1$";
export const LIMITE_BYTES_BCRYPT = 72;
// Teto de bytes aceito antes de qualquer processamento (proteção contra entradas enormes).
export const LIMITE_BYTES_ENTRADA = 1024;

export const bytesUtf8 = (senha) => Buffer.byteLength(String(senha ?? ""), "utf8");

const preHash = (senha) => crypto.createHash("sha256").update(String(senha), "utf8").digest("base64");

export const precisaPreHash = (senha) => bytesUtf8(senha) > LIMITE_BYTES_BCRYPT;

export const gerarHashSenha = async (senha, custo = 12) => {
  if (typeof senha !== "string" || bytesUtf8(senha) > LIMITE_BYTES_ENTRADA) throw new Error("Senha inválida");
  if (precisaPreHash(senha)) return `${PREFIXO_PRE_HASH}${await bcrypt.hash(preHash(senha), custo)}`;
  return bcrypt.hash(senha, custo);
};

/**
 * Compara a senha com o hash armazenado (formato legado ou com pré-hash).
 * Entradas acima do teto de bytes são recusadas sem processamento.
 */
export const conferirSenha = async (senha, hash) => {
  if (typeof senha !== "string" || typeof hash !== "string" || bytesUtf8(senha) > LIMITE_BYTES_ENTRADA) return false;
  if (hash.startsWith(PREFIXO_PRE_HASH)) return bcrypt.compare(preHash(senha), hash.slice(PREFIXO_PRE_HASH.length));
  return bcrypt.compare(senha, hash);
};

// Hash legado de uma senha longa: o bcrypt ignorou os bytes após o 72º. Após um
// login bem-sucedido, a senha é regravada no formato sem truncamento.
export const hashLegadoTruncado = (senha, hash) => (
  typeof hash === "string" && !hash.startsWith(PREFIXO_PRE_HASH) && precisaPreHash(senha)
);
