import { effectivePermissions } from "../utils/permissions.js";
import Usuario from "../models/Usuario.js";
import { gerarHashSenha, hashLegadoTruncado } from "../utils/senhaHash.js";
import { validarNovaSenha } from "../services/senhaPolicyService.js";
import { configSenha } from "../config/seguranca.js";
import { avaliarPendencias, codigoPendencia } from "../middlewares/authMiddleware.js";
import { iniciarSessao, revogarSessao } from "../services/sessaoService.js";
import { obterRequisitosAceite, registrarManifestacoes } from "../services/documentoLegalService.js";
import { registrarEvento } from "../services/eventoSegurancaService.js";
import { consumirLimite } from "../services/limiteDistribuidoService.js";
import {
  carregarUsuarioComSegredos,
  compararSenhaTempoConstante,
  emitirDesafioMfa,
  enviarVerificacaoEmail,
  lerDesafioMfa,
  verificarSegundoFator,
} from "../services/contaService.js";
import { isValidEmail, sendServerError } from "../utils/validation.js";
import { measureStage } from "../utils/performance.js";
import { cadastroExternoBloqueiaAcesso } from "../utils/userAccess.js";
import {
  buildDocumentDuplicateCandidates,
  getCadastroDocumentType,
  normalizeDigits,
  validateCadastroGroomerPayload,
  validateCadastroPayload,
} from "../utils/cadastroValidation.js";

// Manifestações enviadas no cadastro: { aceites: { termos_uso: { documentoId, confirmado }, ... } }.
const manifestacoesDoCadastro = (body, requisitos) => {
  const enviados = body?.aceites && typeof body.aceites === "object" ? body.aceites : {};
  const itens = [];
  const faltando = [];
  for (const tipo of Object.keys(requisitos.documentos)) {
    const item = enviados[tipo];
    if (item && item.confirmado === true && typeof item.documentoId === "string") {
      itens.push({ tipo, documentoId: item.documentoId, confirmado: true });
    } else {
      faltando.push(tipo);
    }
  }
  return { itens, faltando };
};

const cadastrarContaExterna = async (
  req,
  res,
  { tipo, validatePayload, fields, message }
) => {
  try {
    const parsed = validatePayload(req.body);
    if (!parsed.valid) {
      return res.status(400).json({
        message: "Dados de cadastro inválidos",
        errors: parsed.errors,
      });
    }

    const documentCandidates = buildDocumentDuplicateCandidates(parsed.data.cnpj);
    const duplicateConditions = [{ email: parsed.data.email }];
    if (documentCandidates.length > 0) {
      duplicateConditions.push({ cnpj: { $in: documentCandidates } });
    }

    const usuariosExistentes = await Usuario.find({ $or: duplicateConditions })
      .select("email cnpj")
      .lean();
    const duplicateErrors = {};

    for (const usuario of usuariosExistentes) {
      if (usuario.email?.trim().toLowerCase() === parsed.data.email) {
        duplicateErrors.email = "Este e-mail já está cadastrado.";
      }
      if (
        parsed.data.cnpj &&
        normalizeDigits(usuario.cnpj) === parsed.data.cnpj
      ) {
        const documentType = getCadastroDocumentType(parsed.data.cnpj);
        duplicateErrors.cnpj = documentType === "cpf"
          ? "Este CPF já está cadastrado."
          : "Este CNPJ já está cadastrado.";
      }
    }

    if (Object.keys(duplicateErrors).length > 0) {
      return res.status(409).json({
        message: "Não foi possível concluir o cadastro.",
        errors: duplicateErrors,
      });
    }

    // Documentos vigentes: com o aceite obrigatório ativo, o cadastro exige as
    // manifestações (Termos: aceite; Política: ciência), registradas separadamente.
    const requisitos = await obterRequisitosAceite();
    const manifestacoes = manifestacoesDoCadastro(req.body, requisitos);
    if (requisitos.aceiteObrigatorio && manifestacoes.faltando.length > 0) {
      return res.status(400).json({
        message: "Leia e aceite os Termos de Uso e declare ciência da Política de Privacidade.",
        errors: { aceites: "Confirme os documentos para enviar o cadastro." },
        documentos: requisitos.documentos,
      });
    }

    // Mesma política da alteração e da recuperação de senha (senhas comuns, vazadas, dados da conta).
    const politica = await validarNovaSenha(parsed.data.senha, { email: parsed.data.email, nome: parsed.data.nomeResponsavel });
    if (!politica.valida) {
      return res.status(400).json({ message: "Dados de cadastro inválidos", errors: { senha: politica.mensagem } });
    }

    const senhaHash = await gerarHashSenha(parsed.data.senha, configSenha().bcryptCusto);

    const cadastro = {
      nomeResponsavel: parsed.data.nomeResponsavel,
      email: parsed.data.email,
      senha: senhaHash,
      tipo,
      statusCadastro: "pendente",
    };
    for (const field of fields) {
      if (parsed.data[field]) cadastro[field] = parsed.data[field];
    }

    const novoUsuario = await Usuario.create(cadastro);

    if (manifestacoes.itens.length > 0) {
      await registrarManifestacoes({ usuario: novoUsuario, manifestacoes: manifestacoes.itens, req, origem: "cadastro" })
        .catch(() => {});
    }
    // Verificação de e-mail para novos cadastros (não bloqueia o cadastro se o envio falhar).
    await enviarVerificacaoEmail(novoUsuario).catch(() => {});

    return res.status(201).json({
      message,
      usuario: {
        id: novoUsuario._id,
        nomeResponsavel: novoUsuario.nomeResponsavel,
        email: novoUsuario.email,
        tipo: novoUsuario.tipo,
        statusCadastro: novoUsuario.statusCadastro,
      },
    });
  } catch (error) {
    if (error?.code === 11000) {
      const field = (error.keyPattern?.cnpj || error.keyValue?.cnpj) ? "cnpj" : "email";
      const documentType = getCadastroDocumentType(req.body?.cnpj);
      return res.status(409).json({
        message: "Não foi possível concluir o cadastro.",
        errors: {
          [field]: field === "cnpj"
            ? `Este ${documentType === "cpf" ? "CPF" : "CNPJ"} já está cadastrado.`
            : "Este e-mail já está cadastrado.",
        },
      });
    }
    return sendServerError(res);
  }
};

export const cadastrar = (req, res) => cadastrarContaExterna(req, res, {
  tipo: "cliente",
  validatePayload: validateCadastroPayload,
  fields: ["razaoSocial", "nomeFantasia", "cnpj", "telefone", "whatsapp"],
  message: "Cadastro realizado com sucesso. Aguarde aprovação.",
});

export const cadastrarGroomer = (req, res) => cadastrarContaExterna(req, res, {
  tipo: "groomer",
  validatePayload: validateCadastroGroomerPayload,
  fields: [
    "cnpj",
    "whatsapp",
    "cidade",
    "estado",
    "nomeProfissional",
    "instagram",
    "tiktok",
    "observacaoCadastro",
  ],
  message: "Cadastro de Groomer enviado com sucesso. Aguarde aprovação.",
});

// Resposta comum do login concluído (com ou sem segundo fator).
const concluirLogin = async (req, res, usuario, { mfa = false } = {}) => {
  usuario.ultimoLogin = new Date();
  await measureStage(req, "query.login_atualizar", () => usuario.save());

  const { token, sessaoId } = await measureStage(req, "auth.sessao_criar", () =>
    iniciarSessao(usuario, req, { mfa })
  );
  await registrarEvento({ tipo: "login_sucesso", usuarioId: usuario._id, req, detalhes: { mfa, sessaoId } });
  const pendencias = await avaliarPendencias(usuario);

  return res.status(200).json({
    message: "Login realizado com sucesso",
    token,
    usuario: {
      id: usuario._id,
      nomeResponsavel: usuario.nomeResponsavel,
      email: usuario.email,
      tipo: usuario.tipo,
      permissoes: usuario.permissoes,
      permissoesEfetivas: effectivePermissions(usuario),
      tabelaPrecoId: usuario.tabelaPrecoId,
      statusCadastro: usuario.statusCadastro,
      emailVerificado: Boolean(usuario.emailVerificadoEm),
      mfaAtivo: Boolean(usuario.mfa?.ativo),
    },
    pendencia: codigoPendencia(pendencias),
  });
};

export const login = async (req, res) => {
  try {
    const { email, senha } = req.body;

    if (!isValidEmail(email) || typeof senha !== "string") {
      return res.status(401).json({
        message: "E-mail ou senha inválidos",
      });
    }

    const usuario = await measureStage(req, "query.login_usuario", () =>
      Usuario.findOne({
        email: email.trim().toLowerCase(),
      })
    );

    // Sempre executa a comparação (hash fictício quando a conta não existe),
    // para que o tempo de resposta não revele quais e-mails estão cadastrados.
    const senhaCorreta = await measureStage(req, "cpu.bcrypt", () =>
      compararSenhaTempoConstante(senha, usuario?.senha)
    );

    if (!usuario || !senhaCorreta) {
      if (usuario) await registrarEvento({ tipo: "login_falha", usuarioId: usuario._id, req });
      return res.status(401).json({
        message: "E-mail ou senha inválidos",
      });
    }

    // Hash antigo de senha com mais de 72 bytes (o bcrypt ignorou o final):
    // regrava no formato sem truncamento, aproveitando a senha correta recebida.
    const regravarSenha = hashLegadoTruncado(senha, usuario.senha);
    if (regravarSenha) usuario.senha = await gerarHashSenha(senha, configSenha().bcryptCusto);

    if (!usuario.ativo) {
      return res.status(403).json({
        message: "Usuário desativado",
      });
    }

    if (usuario.encerradaEm) {
      return res.status(403).json({ message: "Usuário desativado" });
    }

    if (cadastroExternoBloqueiaAcesso(usuario)) {
      if (usuario.statusCadastro === 'pendente' || usuario.statusCadastro === 'reprovado') {
        return res.status(403).json({
          code: usuario.statusCadastro === 'pendente' ? 'REGISTRATION_PENDING' : 'REGISTRATION_REJECTED',
          status: usuario.statusCadastro,
          message: usuario.statusCadastro === 'pendente' ? 'Cadastro ainda não aprovado.' : 'Cadastro não aprovado.',
        });
      }
      return res.status(403).json({
        message: "Cadastro ainda não aprovado pelo administrador",
      });
    }

    if (usuario.mfa?.ativo) {
      if (regravarSenha) await usuario.save();
      return res.status(200).json({
        mfaObrigatorio: true,
        desafio: emitirDesafioMfa(usuario),
        message: "Informe o código do aplicativo autenticador.",
      });
    }

    return await concluirLogin(req, res, usuario);
  } catch (error) {
    return sendServerError(res);
  }
};

// Segunda etapa do login para contas com 2FA (código TOTP ou de recuperação).
export const loginSegundoFator = async (req, res) => {
  try {
    const desafio = lerDesafioMfa(req.body?.desafio);
    if (!desafio) {
      return res.status(401).json({ code: "DESAFIO_EXPIRADO", message: "A verificação expirou. Entre novamente." });
    }

    const tentativa = await consumirLimite(`mfa-login:${desafio.uid}`, { max: 5, janelaMs: 10 * 60 * 1000 });
    if (!tentativa.permitido) {
      res.setHeader("Retry-After", String(tentativa.retryAfterSegundos));
      await registrarEvento({ tipo: "login_bloqueado", usuarioId: desafio.uid, req, detalhes: { etapa: "mfa" } });
      return res.status(429).json({ message: "Muitas tentativas de verificação. Aguarde alguns minutos." });
    }

    const usuario = await carregarUsuarioComSegredos(desafio.uid);
    if (
      !usuario ||
      !usuario.ativo ||
      usuario.encerradaEm ||
      cadastroExternoBloqueiaAcesso(usuario) ||
      (usuario.tokenVersion ?? 0) !== desafio.tv ||
      !usuario.mfa?.ativo
    ) {
      return res.status(401).json({ code: "DESAFIO_EXPIRADO", message: "A verificação expirou. Entre novamente." });
    }

    const resultado = await verificarSegundoFator(usuario, req.body?.codigo);
    if (!resultado.ok) {
      await registrarEvento({ tipo: "login_mfa_falha", usuarioId: usuario._id, req });
      return res.status(401).json({ code: "MFA_INVALIDO", message: "Código inválido. Tente novamente." });
    }

    // Cada desafio vale para um único login concluído.
    const usoDesafio = await consumirLimite(`mfa-desafio:${desafio.jti || desafio.uid + desafio.iat}`, { max: 1, janelaMs: 10 * 60 * 1000 });
    if (!usoDesafio.permitido) {
      return res.status(401).json({ code: "DESAFIO_EXPIRADO", message: "A verificação expirou. Entre novamente." });
    }

    return await concluirLogin(req, res, usuario, { mfa: true });
  } catch (error) {
    return sendServerError(res);
  }
};

export const logout = async (req, res) => {
  try {
    if (req.sessaoId) await revogarSessao(req.usuario._id, req.sessaoId, "logout");
    await registrarEvento({ tipo: "logout", usuarioId: req.usuario._id, req });
    return res.status(204).end();
  } catch {
    return sendServerError(res);
  }
};
