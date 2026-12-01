import crypto from "node:crypto";

// Utilitários criptográficos e de identificação de requisições.

export const gerarTokenAleatorio = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");

export const sha256 = (valor) => crypto.createHash("sha256").update(String(valor)).digest("hex");

export const TOKEN_REGEX = /^[A-Za-z0-9_-]{32,128}$/;
export const tokenFormatoValido = (token) => typeof token === "string" && TOKEN_REGEX.test(token);

export const normalizarEmail = (email) => (typeof email === "string" ? email.trim().toLowerCase() : "");

export const emailFormatoValido = (email) => (
  typeof email === "string" &&
  email.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
);

// Hash estável do e-mail para contadores e registros sem expor o endereço.
export const hashEmail = (email) => sha256(`email:${normalizarEmail(email)}`);

export const mascararEmail = (email) => {
  const normalizado = normalizarEmail(email);
  const [usuario = "", dominio = ""] = normalizado.split("@");
  if (!dominio) return "***";
  const visivel = usuario.length <= 2 ? usuario.slice(0, 1) : usuario.slice(0, 2);
  return `${visivel}***@${dominio}`;
};

export const comparacaoSegura = (a, b) => {
  const bufferA = Buffer.from(String(a));
  const bufferB = Buffer.from(String(b));
  if (bufferA.length !== bufferB.length) return false;
  return crypto.timingSafeEqual(bufferA, bufferB);
};

export const ipDaRequisicao = (req) => String(req?.ip || req?.socket?.remoteAddress || "").slice(0, 64);

// Resumo do agente do usuário: navegador, sistema e tipo de dispositivo.
// O cabeçalho completo não é armazenado (minimização de dados).
export const resumirDispositivo = (userAgent) => {
  const ua = typeof userAgent === "string" ? userAgent.slice(0, 512) : "";
  const navegador = /Edg\//.test(ua) ? "Edge"
    : /OPR\/|Opera/.test(ua) ? "Opera"
      : /SamsungBrowser/.test(ua) ? "Samsung Internet"
        : /Firefox\//.test(ua) ? "Firefox"
          : /Chrome\//.test(ua) ? "Chrome"
            : /Safari\//.test(ua) ? "Safari"
              : "Navegador desconhecido";
  const sistema = /Windows/.test(ua) ? "Windows"
    : /Android/.test(ua) ? "Android"
      : /iPhone|iPad|iPod/.test(ua) ? "iOS"
        : /Mac OS X|Macintosh/.test(ua) ? "macOS"
          : /Linux/.test(ua) ? "Linux"
            : "Sistema desconhecido";
  const dispositivo = /iPad|Tablet/.test(ua) ? "tablet"
    : /Mobi|Android|iPhone/.test(ua) ? "celular"
      : ua ? "computador" : "desconhecido";
  return { navegador, sistema, dispositivo, descricao: `${navegador} · ${sistema}` };
};

export const contextoRequisicao = (req) => {
  const dispositivo = resumirDispositivo(req?.headers?.["user-agent"]);
  return { ip: ipDaRequisicao(req), dispositivo: dispositivo.descricao, resumo: dispositivo };
};

export const esperar = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
