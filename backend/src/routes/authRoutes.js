import { effectivePermissions } from "../utils/permissions.js";
import { permitirComPendencias, proteger, codigoPendencia } from "../middlewares/authMiddleware.js";
import express from "express";
import { cadastrar, cadastrarGroomer, login, loginSegundoFator, logout } from "../controllers/authController.js";
import {
  cadastroLimiter,
  loginLimiter,
  mfaLoginLimiter,
  recuperacaoSenhaLimiter,
  tokenPublicoLimiter,
} from "../middlewares/rateLimitMiddleware.js";
import { consumirLimite, limiteDistribuido } from "../services/limiteDistribuidoService.js";
import {
  cancelarAlteracaoEmail,
  confirmarAlteracaoEmail,
  confirmarVerificacaoEmail,
  redefinirSenha,
  solicitarRecuperacaoSenha,
  validarTokenRecuperacao,
} from "../services/contaService.js";
import { esperar, hashEmail, ipDaRequisicao } from "../utils/seguranca.js";
import { tratar } from "../utils/respostas.js";

const router = express.Router();

// Limites que valem entre instâncias do Cloud Run.
const loginContaLimiter = limiteDistribuido({
  prefixo: "login-conta",
  max: 20,
  janelaMs: 15 * 60 * 1000,
  // A chave é o hash do e-mail informado (existindo ou não a conta).
  chave: (req) => (typeof req.body?.email === "string" ? hashEmail(req.body.email) : null),
  mensagem: "Muitas tentativas de login. Tente novamente mais tarde.",
});
const recuperacaoIpLimiter = limiteDistribuido({
  prefixo: "recuperacao-ip",
  max: 20,
  janelaMs: 60 * 60 * 1000,
  chave: ipDaRequisicao,
  mensagem: "Muitas solicitações. Tente novamente mais tarde.",
});
const tokenIpLimiter = limiteDistribuido({
  prefixo: "token-ip",
  max: 60,
  janelaMs: 60 * 60 * 1000,
  chave: ipDaRequisicao,
  mensagem: "Muitas tentativas. Tente novamente mais tarde.",
});

const MENSAGEM_RECUPERACAO = "Se houver uma conta ativa com este e-mail, enviaremos as instruções para redefinir a senha.";
const TEMPO_MINIMO_RECUPERACAO_MS = 1200;

router.get("/me", permitirComPendencias, proteger, (req, res) => {
  const usuario = req.usuario.toObject ? req.usuario.toObject() : { ...req.usuario };
  delete usuario.tokenVersion;
  delete usuario.aceitesVigentes;
  const mfaAtivo = Boolean(usuario.mfa?.ativo);
  delete usuario.mfa;
  const emailVerificado = Boolean(usuario.emailVerificadoEm);
  delete usuario.emailVerificadoEm;
  delete usuario.encerradaEm;
  const pendencias = req.pendencias || { aceites: [] };
  return res.json({
    usuario: { ...usuario, permissoesEfetivas: effectivePermissions(usuario), mfaAtivo, emailVerificado },
    pendencia: codigoPendencia(pendencias),
    pendencias: pendencias.aceites.map(({ tipo, versao }) => ({ tipo, versao })),
  });
});
router.post("/cadastro", cadastroLimiter, cadastrar);
router.post("/cadastro-groomer", cadastroLimiter, cadastrarGroomer);
router.post("/login", loginLimiter, loginContaLimiter, login);
router.post("/login/2fa", mfaLoginLimiter, loginSegundoFator);
router.post("/logout", permitirComPendencias, proteger, logout);

// Recuperação de senha: resposta sempre genérica e com tempo mínimo, para não
// revelar quais e-mails possuem conta.
router.post("/senha/esqueci", recuperacaoSenhaLimiter, recuperacaoIpLimiter, async (req, res) => {
  const inicio = Date.now();
  const email = req.body?.email;
  try {
    const limite = typeof email === "string"
      ? await consumirLimite(`recuperacao-email:${hashEmail(email)}`, { max: 3, janelaMs: 60 * 60 * 1000 })
      : { permitido: false };
    if (limite.permitido) {
      // O envio continua mesmo que ultrapasse o tempo mínimo; a resposta não depende dele.
      const envio = solicitarRecuperacaoSenha(email, req).catch(() => null);
      await Promise.race([envio, esperar(TEMPO_MINIMO_RECUPERACAO_MS)]);
    }
  } catch {
    // Erros internos não alteram a resposta.
  }
  const restante = TEMPO_MINIMO_RECUPERACAO_MS - (Date.now() - inicio);
  if (restante > 0) await esperar(restante + Math.floor(Math.random() * 150));
  return res.status(202).json({ message: MENSAGEM_RECUPERACAO });
});

router.post("/senha/validar-token", tokenPublicoLimiter, tokenIpLimiter, tratar(async (req, res) => {
  const valido = await validarTokenRecuperacao(req.body?.token);
  if (!valido) return res.status(400).json({ code: "TOKEN_INVALIDO", message: "Link inválido ou expirado. Solicite uma nova redefinição." });
  return res.json({ valido: true, expiraEm: valido.expiraEm });
}));

router.post("/senha/redefinir", tokenPublicoLimiter, tokenIpLimiter, tratar(async (req, res) => {
  const { token, novaSenha, confirmacaoSenha } = req.body || {};
  if (typeof novaSenha !== "string" || novaSenha !== confirmacaoSenha) {
    return res.status(400).json({ code: "SENHAS_DIFERENTES", message: "A confirmação não confere com a nova senha." });
  }
  await redefinirSenha({ token, novaSenha, req });
  return res.json({ message: "Senha redefinida. Entre com a nova senha." });
}));

router.post("/email/verificar", tokenPublicoLimiter, tokenIpLimiter, tratar(async (req, res) => {
  await confirmarVerificacaoEmail({ token: req.body?.token, req });
  return res.json({ message: "E-mail confirmado." });
}));

router.post("/email/confirmar-alteracao", tokenPublicoLimiter, tokenIpLimiter, tratar(async (req, res) => {
  const acao = req.body?.acao === "antigo" ? "antigo" : "novo";
  const resultado = await confirmarAlteracaoEmail({ acao, token: req.body?.token, req });
  return res.json({
    concluida: resultado.concluida,
    message: resultado.concluida
      ? "E-mail alterado. Entre novamente usando o novo endereço."
      : "Confirmação registrada. Falta a confirmação do outro endereço de e-mail.",
  });
}));

router.post("/email/cancelar-alteracao", tokenPublicoLimiter, tokenIpLimiter, tratar(async (req, res) => {
  await cancelarAlteracaoEmail({ token: req.body?.token, req });
  return res.json({ message: "Alteração de e-mail cancelada. Recomendamos trocar sua senha." });
}));

export default router;
