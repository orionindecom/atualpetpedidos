import crypto from "node:crypto";
import { configMfa } from "../config/seguranca.js";

// TOTP (RFC 6238) com HMAC-SHA1, 6 dígitos e passo de 30 segundos —
// compatível com Google Authenticator, Microsoft Authenticator, Authy etc.
// O segredo é cifrado em repouso com AES-256-GCM (chave MFA_ENCRYPTION_KEY).

const ALFABETO_BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const PASSO_SEGUNDOS = 30;
const DIGITOS = 6;

export const base32Codificar = (buffer) => {
  let bits = 0;
  let valor = 0;
  let saida = "";
  for (const byte of buffer) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      saida += ALFABETO_BASE32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += ALFABETO_BASE32[(valor << (5 - bits)) & 31];
  return saida;
};

export const base32Decodificar = (texto) => {
  const limpo = String(texto).toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = 0;
  let valor = 0;
  const bytes = [];
  for (const caractere of limpo) {
    const indice = ALFABETO_BASE32.indexOf(caractere);
    if (indice < 0) throw new Error("Base32 inválido");
    valor = (valor << 5) | indice;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
};

export const gerarSegredoTotp = () => base32Codificar(crypto.randomBytes(20));

export const hotp = (segredoBase32, contador) => {
  const chave = base32Decodificar(segredoBase32);
  const mensagem = Buffer.alloc(8);
  mensagem.writeBigUInt64BE(BigInt(contador));
  const hmac = crypto.createHmac("sha1", chave).update(mensagem).digest();
  const deslocamento = hmac[hmac.length - 1] & 0x0f;
  const binario = ((hmac[deslocamento] & 0x7f) << 24)
    | (hmac[deslocamento + 1] << 16)
    | (hmac[deslocamento + 2] << 8)
    | hmac[deslocamento + 3];
  return String(binario % 10 ** DIGITOS).padStart(DIGITOS, "0");
};

export const passoAtual = (agoraMs = Date.now()) => Math.floor(agoraMs / 1000 / PASSO_SEGUNDOS);

/**
 * Verifica o código e devolve o passo correspondente (para impedir reutilização)
 * ou null. Aceita uma janela de ±1 passo para tolerar diferença de relógio.
 */
export const verificarTotp = (segredoBase32, codigo, { agoraMs = Date.now(), janela = 1, ultimoPassoUsado = null } = {}) => {
  if (typeof codigo !== "string" || !/^\d{6}$/.test(codigo)) return null;
  const atual = passoAtual(agoraMs);
  let encontrado = null;
  // Percorre toda a janela sem interromper, para manter tempo constante.
  for (let desvio = -janela; desvio <= janela; desvio += 1) {
    const passo = atual + desvio;
    const esperado = hotp(segredoBase32, passo);
    if (crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(codigo)) && encontrado === null) {
      encontrado = passo;
    }
  }
  if (encontrado === null) return null;
  if (ultimoPassoUsado !== null && ultimoPassoUsado !== undefined && encontrado <= ultimoPassoUsado) return null;
  return encontrado;
};

export const montarUriOtpauth = ({ segredo, conta, emissor = configMfa().emissor }) => {
  const rotulo = encodeURIComponent(`${emissor}:${conta}`);
  const parametros = new URLSearchParams({ secret: segredo, issuer: emissor, algorithm: "SHA1", digits: String(DIGITOS), period: String(PASSO_SEGUNDOS) });
  return `otpauth://totp/${rotulo}?${parametros.toString()}`;
};

// ---------------------------------------------------------------------------
// Cifragem do segredo em repouso.
const obterChave = () => {
  const { chave } = configMfa();
  if (!chave) return null;
  const buffer = Buffer.from(chave, "base64");
  return buffer.length === 32 ? buffer : null;
};

export const mfaDisponivel = () => Boolean(obterChave());

export const cifrarSegredo = (segredo) => {
  const chave = obterChave();
  if (!chave) throw new Error("MFA_ENCRYPTION_KEY ausente ou inválida");
  const iv = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv("aes-256-gcm", chave, iv, { authTagLength: 16 });
  const conteudo = Buffer.concat([cifra.update(segredo, "utf8"), cifra.final()]);
  const tag = cifra.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), conteudo.toString("base64url")].join(":");
};

export const decifrarSegredo = (valor) => {
  const chave = obterChave();
  if (!chave) throw new Error("MFA_ENCRYPTION_KEY ausente ou inválida");
  const [versao, iv, tag, conteudo] = String(valor).split(":");
  if (versao !== "v1") throw new Error("Formato de segredo desconhecido");
  // Tag de 16 bytes exigida: tags truncadas são recusadas.
  const tagBuffer = Buffer.from(tag, "base64url");
  if (tagBuffer.length !== 16) throw new Error("Tag de autenticação inválida");
  const decifra = crypto.createDecipheriv("aes-256-gcm", chave, Buffer.from(iv, "base64url"), { authTagLength: 16 });
  decifra.setAuthTag(tagBuffer);
  return Buffer.concat([decifra.update(Buffer.from(conteudo, "base64url")), decifra.final()]).toString("utf8");
};

// ---------------------------------------------------------------------------
// Códigos de recuperação: 10 códigos aleatórios de uso único, guardados como hash.
const ALFABETO_RECUPERACAO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const normalizarCodigoRecuperacao = (codigo) => String(codigo || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export const hashCodigoRecuperacao = (codigo) => crypto
  .createHash("sha256")
  .update(`recuperacao:${normalizarCodigoRecuperacao(codigo)}`)
  .digest("hex");

export const gerarCodigosRecuperacao = (quantidade = 10) => Array.from({ length: quantidade }, () => {
  const bytes = crypto.randomBytes(10);
  const caracteres = [...bytes].map((byte) => ALFABETO_RECUPERACAO[byte % ALFABETO_RECUPERACAO.length]).join("");
  return `${caracteres.slice(0, 5)}-${caracteres.slice(5)}`;
});
