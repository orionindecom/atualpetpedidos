import jwt from "jsonwebtoken";
import Usuario from "../models/Usuario.js";
import { Sessao } from "../models/seguranca.js";
import { configMfa, configPrivacidade, configSessao } from "../config/seguranca.js";
import { obterRequisitosAceite, pendenciasDeAceite } from "../services/documentoLegalService.js";
import { measureStage, measureStageSync } from "../utils/performance.js";
import { cadastroExternoBloqueiaAcesso } from "../utils/userAccess.js";

const getJwtSecret = () => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET ausente ou fraco");
  }

  return process.env.JWT_SECRET;
};

const CAMPOS_USUARIO =
  "_id tipo tabelaPrecoId statusCadastro ativo tokenVersion nomeResponsavel nomeFantasia nomeProfissional permissoes vendedorResponsavelId aceitesVigentes emailVerificadoEm mfa.ativo encerradaEm";

// Rotas estritamente necessárias para regularizar a conta (aceite, privacidade,
// logout, 2FA) marcam a requisição antes de `proteger`.
export const permitirComPendencias = (req, res, next) => {
  req.permitirComPendencias = true;
  return next();
};

/**
 * Pendências que bloqueiam o uso normal da Central:
 * - aceite obrigatório da versão vigente dos Termos/Política (quando ativado);
 * - 2FA obrigatório para perfis configurados em MFA_OBRIGATORIO_PERFIS;
 * - e-mail verificado (quando EXIGIR_EMAIL_VERIFICADO=true).
 */
export const avaliarPendencias = async (usuario) => {
  const requisitos = await obterRequisitosAceite().catch(() => null);
  const aceites = pendenciasDeAceite(usuario, requisitos);
  const mfaObrigatorio = configMfa().perfisObrigatorios.includes(usuario.tipo) && !usuario.mfa?.ativo;
  const emailPendente = configPrivacidade().exigirEmailVerificado && !usuario.emailVerificadoEm;
  return { aceites, mfaObrigatorio, emailPendente };
};

export const codigoPendencia = (pendencias) => {
  if (pendencias.aceites.length > 0) return "ACEITE_PENDENTE";
  if (pendencias.mfaObrigatorio) return "MFA_OBRIGATORIO";
  if (pendencias.emailPendente) return "EMAIL_NAO_VERIFICADO";
  return null;
};

const MENSAGENS_PENDENCIA = {
  ACEITE_PENDENTE: "Leia e aceite a versão vigente dos Termos de Uso e da Política de Privacidade para continuar.",
  MFA_OBRIGATORIO: "Ative a autenticação em dois fatores para continuar.",
  EMAIL_NAO_VERIFICADO: "Confirme seu e-mail para continuar.",
};

export const proteger = async (req, res, next) => {
  try {
    let token;

    const authHeader = req.headers.authorization;

    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.split(" ")[1];
    }

    if (!token) {
      return res.status(401).json({
        message: "Token não informado",
      });
    }

    const decoded = measureStageSync(req, "auth.jwt", () =>
      jwt.verify(token, getJwtSecret(), {
        algorithms: ["HS256"],
      })
    );

    // Tokens de propósito específico (2FA pendente, operador logístico) não são de acesso.
    if (!decoded?.id || decoded.purpose) {
      return res.status(401).json({ message: "Token inválido" });
    }

    if (!decoded.sid && configSessao().exigirIdentificador) {
      return res.status(401).json({ message: "Sessão expirada" });
    }

    const [usuario, sessao] = await Promise.all([
      measureStage(req, "auth.usuario", () =>
        Usuario.findById(decoded.id).select(CAMPOS_USUARIO)
      ),
      decoded.sid
        ? measureStage(req, "auth.sessao", () =>
          Sessao.findById(decoded.sid).select("usuarioId revogadaEm expiraEm ultimoUsoEm").lean()
        )
        : null,
    ]);
    req.usuario = usuario;

    if (!req.usuario) {
      return res.status(401).json({
        message: "Token inválido",
      });
    }

    if (!req.usuario.ativo) {
      return res.status(403).json({
        message: "Usuário desativado",
      });
    }

    if (req.usuario.encerradaEm) {
      return res.status(403).json({
        message: "Usuário desativado",
      });
    }

    if (cadastroExternoBloqueiaAcesso(req.usuario)) {
      return res.status(403).json({
        message: "Cadastro não aprovado",
      });
    }

    if (
      decoded.tipo !== req.usuario.tipo ||
      (decoded.tokenVersion ?? 0) !== (req.usuario.tokenVersion ?? 0)
    ) {
      return res.status(401).json({
        message: "Sessão expirada",
      });
    }

    if (decoded.sid) {
      if (
        !sessao ||
        sessao.revogadaEm ||
        String(sessao.usuarioId) !== String(req.usuario._id) ||
        new Date(sessao.expiraEm).getTime() <= Date.now()
      ) {
        return res.status(401).json({ message: "Sessão expirada" });
      }
      req.sessaoId = sessao._id;
      // Atualização espaçada do último uso, sem custo a cada requisição.
      if (Date.now() - new Date(sessao.ultimoUsoEm).getTime() > configSessao().atualizarUltimoUsoMs) {
        Sessao.updateOne({ _id: sessao._id }, { $set: { ultimoUsoEm: new Date() } }).catch(() => {});
      }
    }

    // Validação no backend (inclusive para tokens emitidos antes da publicação).
    const pendencias = await measureStage(req, "auth.pendencias", () => avaliarPendencias(req.usuario));
    req.pendencias = pendencias;
    const codigo = codigoPendencia(pendencias);
    if (codigo && !req.permitirComPendencias) {
      return res.status(403).json({
        code: codigo,
        message: MENSAGENS_PENDENCIA[codigo],
        pendencias: pendencias.aceites.map(({ tipo, versao }) => ({ tipo, versao })),
      });
    }

    return next();
  } catch (error) {
    return res.status(401).json({
      message: "Token inválido",
    });
  }
};
