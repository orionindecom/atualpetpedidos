import jwt from "jsonwebtoken";
import { limitesDesativadosParaVarredura } from "../utils/limitesHomologacao.js";

const stores = new Map();
const MAX_KEYS_PER_STORE = 100000;

const getClientKey = (req) => req.ip || req.socket?.remoteAddress || "unknown";

const cleanupExpiredEntries = () => {
  const now = Date.now();

  for (const store of stores.values()) {
    for (const [key, entry] of store.entries()) {
      if (entry.resetAt <= now) {
        store.delete(key);
      }
    }
  }
};

const cleanupTimer = setInterval(cleanupExpiredEntries, 60 * 1000);
cleanupTimer.unref();

export const rateLimit = ({
  windowMs,
  max,
  message = "Muitas requisições. Tente novamente mais tarde.",
  keyPrefix = "global",
  keyGenerator = getClientKey,
  skipSuccessfulRequests = false,
}) => {
  if (!stores.has(keyPrefix)) {
    stores.set(keyPrefix, new Map());
  }

  const store = stores.get(keyPrefix);

  return (req, res, next) => {
    if (limitesDesativadosParaVarredura()) return next();
    const now = Date.now();
    const key = keyGenerator(req);
    const current = store.get(key);

    if (!current && store.size >= MAX_KEYS_PER_STORE) {
      cleanupExpiredEntries();

      if (store.size >= MAX_KEYS_PER_STORE) {
        store.delete(store.keys().next().value);
      }
    }

    if (!current || current.resetAt <= now) {
      const entry = {
        count: 1,
        resetAt: now + windowMs,
      };

      store.set(key, entry);
      res.setHeader("RateLimit-Limit", String(max));
      res.setHeader("RateLimit-Remaining", String(Math.max(max - 1, 0)));
      res.setHeader("RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));

      if (skipSuccessfulRequests) {
        res.once("finish", () => {
          if (res.statusCode < 400) entry.count = Math.max(entry.count - 1, 0);
        });
      }

      return next();
    }

    current.count += 1;
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader(
      "RateLimit-Remaining",
      String(Math.max(max - current.count, 0))
    );
    res.setHeader("RateLimit-Reset", String(Math.ceil(current.resetAt / 1000)));

    if (current.count > max) {
      const retryAfter = Math.ceil((current.resetAt - now) / 1000);

      res.setHeader("Retry-After", String(retryAfter));

      return res.status(429).json({
        message,
      });
    }

    if (skipSuccessfulRequests) {
      res.once("finish", () => {
        if (res.statusCode < 400) current.count = Math.max(current.count - 1, 0);
      });
    }

    return next();
  };
};

// Identifica o usuário pela assinatura do JWT, sem consultar o banco. Token
// ausente, inválido ou expirado conta como visitante (limite por IP).
export const usuarioDoToken = (req) => {
  const header = req.headers?.authorization;
  const secret = process.env.JWT_SECRET;
  if (typeof header !== "string" || !header.startsWith("Bearer ") || !secret || secret.length < 32) return null;
  try {
    const payload = jwt.verify(header.slice(7), secret, { algorithms: ["HS256"] });
    return payload?.id ? String(payload.id) : null;
  } catch {
    return null;
  }
};

/**
 * Limite geral em camadas:
 * - teto por IP para todo o tráfego (contém inundações, inclusive com tokens válidos);
 * - visitantes: limite por IP, como antes (1000/15 min);
 * - usuários autenticados: limite próprio por usuário, para que uma equipe atrás do
 *   mesmo IP (escritório, CD) não esgote um limite compartilhado.
 * Login, cadastro, PIN e criação de pedidos mantêm limites específicos.
 */
export const criarLimiteGeral = ({
  windowMs = 15 * 60 * 1000,
  maxAnonimo = 1000,
  maxUsuario = 1200,
  maxIp = 6000,
  prefixo = "general",
} = {}) => {
  const teto = rateLimit({ windowMs, max: maxIp, keyPrefix: `${prefixo}-ip` });
  const anonimo = rateLimit({ windowMs, max: maxAnonimo, keyPrefix: `${prefixo}-anonimo` });
  const porUsuario = rateLimit({
    windowMs,
    max: maxUsuario,
    keyPrefix: `${prefixo}-usuario`,
    keyGenerator: (req) => `usuario:${req.limiteUsuarioId}`,
  });
  return (req, res, next) => teto(req, res, () => {
    const usuarioId = usuarioDoToken(req);
    if (!usuarioId) return anonimo(req, res, next);
    req.limiteUsuarioId = usuarioId;
    return porUsuario(req, res, next);
  });
};

export const generalLimiter = criarLimiteGeral();

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  message: "Muitas tentativas de login. Tente novamente mais tarde.",
  keyPrefix: "login",
});

export const cadastroLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  message: "Muitos cadastros a partir desta origem. Tente novamente mais tarde.",
  keyPrefix: "cadastro",
});

// Rotas internas ficam depois da autenticação: o limite é por usuário, para que
// equipes atrás do mesmo IP (escritório, CD) não bloqueiem umas às outras com a
// atualização automática das telas. Sem usuário, vale o IP. O limite geral por IP continua.
export const userOrIpKey = (req) => (req.usuario?._id ? `usuario:${req.usuario._id}` : getClientKey(req));

export const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  keyPrefix: "admin",
  keyGenerator: userOrIpKey,
});

export const pedidoLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: "Muitos pedidos enviados. Tente novamente mais tarde.",
  keyPrefix: "pedido",
  keyGenerator: userOrIpKey,
});

export const pinOperadorLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 6,
  message: "Muitas tentativas de PIN. Aguarde alguns minutos e tente novamente.",
  keyPrefix: "pin-operador",
  keyGenerator: (req) => `${req.usuario?._id || "unknown"}:${getClientKey(req)}`,
  skipSuccessfulRequests: true,
});

// Natal Premiado 2026: rotas públicas (sem login) usadas pelos vendedores externos.
export const natalConsultaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  message: "Muitas consultas. Aguarde alguns minutos e tente novamente.",
  keyPrefix: "natal-consulta",
});

export const natalEnvioLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 40,
  message: "Muitos cadastros enviados a partir desta conexão. Aguarde e tente novamente.",
  keyPrefix: "natal-envio",
});

export const natalEnvioLoteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 400,
  message: "Este link recebeu muitos cadastros em pouco tempo. Aguarde e tente novamente.",
  keyPrefix: "natal-envio-lote",
  keyGenerator: (req) => `lote:${String(req.params?.codigo || "").slice(0, 64)}`,
});

export const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  message: "Muitos uploads enviados. Tente novamente mais tarde.",
  keyPrefix: "upload",
});

// Segurança da conta (limites por instância; os limites distribuídos ficam em
// services/limiteDistribuidoService.js e valem entre instâncias do Cloud Run).
export const recuperacaoSenhaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Muitas solicitações. Aguarde alguns minutos e tente novamente.",
  keyPrefix: "recuperacao-senha",
});

export const tokenPublicoLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
  keyPrefix: "token-publico",
});

export const mfaLoginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  message: "Muitas tentativas de verificação. Aguarde alguns minutos e tente novamente.",
  keyPrefix: "mfa-login",
});

export const contaSensivelLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
  keyPrefix: "conta-sensivel",
  keyGenerator: userOrIpKey,
});

export const privacidadePublicaLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: "Muitas solicitações a partir desta conexão. Tente novamente mais tarde.",
  keyPrefix: "privacidade-publica",
});
