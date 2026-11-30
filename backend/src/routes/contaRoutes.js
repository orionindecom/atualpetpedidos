import express from "express";
import Usuario from "../models/Usuario.js";
import { AceiteDocumento, TIPOS_DOCUMENTO } from "../models/privacidade.js";
import { permitirComPendencias, proteger } from "../middlewares/authMiddleware.js";
import { adminLimiter, contaSensivelLimiter } from "../middlewares/rateLimitMiddleware.js";
import { configMfa } from "../config/seguranca.js";
import {
  alterarSenha,
  cancelarAlteracaoEmail,
  confirmarMfa,
  desativarMfa,
  enviarVerificacaoEmail,
  erroConta,
  exigirReautenticacao,
  iniciarMfa,
  regenerarCodigosRecuperacao,
  solicitarAlteracaoEmail,
} from "../services/contaService.js";
import { listarEventosDoUsuario, registrarEvento } from "../services/eventoSegurancaService.js";
import { consumirLimite } from "../services/limiteDistribuidoService.js";
import { iniciarSessao, listarSessoesAtivas, revogarSessao, revogarSessoes } from "../services/sessaoService.js";
import { mfaDisponivel } from "../services/totpService.js";
import {
  obterRequisitosAceite,
  obterVigente,
  pendenciasDeAceite,
  registrarManifestacoes,
} from "../services/documentoLegalService.js";
import {
  abrirSolicitacaoDaConta,
  cancelarSolicitacaoDoUsuario,
  confirmacaoSimplificada,
  consentimentosAtuais,
  exportarDadosDoUsuario,
  listarSolicitacoesDoUsuario,
  registrarConsentimento,
  solicitarEncerramento,
} from "../services/privacidadeService.js";
import { SolicitacaoTitular } from "../models/privacidade.js";
import { mascararEmail } from "../utils/seguranca.js";
import { texto, tratar } from "../utils/respostas.js";
import { validateObjectIdParam } from "../utils/validation.js";

// "Minha conta": dados, segurança, privacidade e encerramento.
// Rotas em `livre` continuam disponíveis com pendências (aceite, 2FA obrigatório),
// pois servem justamente para regularizar a conta ou exercer direitos do titular.

const router = express.Router();
const LIVRE = [permitirComPendencias, proteger, adminLimiter];
const RESTRITO = [proteger, adminLimiter];

const limitar = async (res, chave, max, janelaMs, mensagem) => {
  const resultado = await consumirLimite(chave, { max, janelaMs });
  if (resultado.permitido) return true;
  res.setHeader("Retry-After", String(resultado.retryAfterSegundos));
  res.status(429).json({ message: mensagem || "Muitas tentativas. Aguarde e tente novamente." });
  return false;
};

// Campos que o próprio titular pode corrigir, por perfil. Dados comerciais
// (CNPJ, razão social, vínculos, tabela, permissões) só por solicitação.
const CAMPOS_EDITAVEIS = {
  cliente: { nomeResponsavel: 120, telefone: 20, whatsapp: 20 },
  groomer: { nomeResponsavel: 120, whatsapp: 20, nomeProfissional: 120, instagram: 60, tiktok: 60, cidade: 80, estado: 2 },
  padrao: { nomeResponsavel: 120, telefone: 20, whatsapp: 20 },
};
const camposEditaveis = (tipo) => CAMPOS_EDITAVEIS[tipo] || CAMPOS_EDITAVEIS.padrao;

// ---------------------------------------------------------------------------
// Perfil
router.get("/perfil", ...LIVRE, tratar(async (req, res) => {
  const usuario = await Usuario.findById(req.usuario._id)
    .select("nomeResponsavel email tipo razaoSocial nomeFantasia cnpj telefone whatsapp cidade estado nomeProfissional instagram tiktok statusCadastro emailVerificadoEm senhaAlteradaEm alteracaoEmail mfa.ativo mfa.ativadoEm mfa.codigosGeradosEm createdAt")
    .lean();
  const requisitos = await obterRequisitosAceite();
  return res.json({
    perfil: {
      ...usuario,
      emailVerificado: Boolean(usuario.emailVerificadoEm),
      alteracaoEmail: usuario.alteracaoEmail?.novoEmail && new Date(usuario.alteracaoEmail.expiraEm) > new Date()
        ? {
          novoEmail: mascararEmail(usuario.alteracaoEmail.novoEmail),
          expiraEm: usuario.alteracaoEmail.expiraEm,
          exigeConfirmacaoAntigo: Boolean(usuario.alteracaoEmail.exigeConfirmacaoAntigo),
          novoConfirmado: Boolean(usuario.alteracaoEmail.novoConfirmadoEm),
          antigoConfirmado: Boolean(usuario.alteracaoEmail.antigoConfirmadoEm),
        }
        : null,
      mfa: { ativo: Boolean(usuario.mfa?.ativo), ativadoEm: usuario.mfa?.ativadoEm || null, codigosGeradosEm: usuario.mfa?.codigosGeradosEm || null },
    },
    camposEditaveis: Object.keys(camposEditaveis(usuario.tipo)),
    mfa: { disponivel: mfaDisponivel(), obrigatorio: configMfa().perfisObrigatorios.includes(usuario.tipo) },
    pendencias: pendenciasDeAceite(req.usuario, requisitos, { ignorarObrigatoriedade: true }),
    aceiteObrigatorio: requisitos.aceiteObrigatorio && requisitos.perfisExigidos.includes(usuario.tipo),
  });
}));

router.patch("/perfil", ...RESTRITO, tratar(async (req, res) => {
  const permitidos = camposEditaveis(req.usuario.tipo);
  const set = {};
  const unset = {};
  for (const [campo, valor] of Object.entries(req.body || {})) {
    if (!Object.hasOwn(permitidos, campo)) throw erroConta(400, `O campo ${campo} não pode ser alterado por aqui. Use uma solicitação de correção.`);
    if (valor !== null && typeof valor !== "string") throw erroConta(400, "Dados inválidos.");
    const limpo = texto(valor, permitidos[campo]);
    if (campo === "nomeResponsavel" && limpo.length < 2) throw erroConta(400, "Informe o nome.");
    if (["telefone", "whatsapp"].includes(campo) && limpo && !/^[\d\s()+-]{8,20}$/.test(limpo)) throw erroConta(400, "Telefone inválido.");
    if (campo === "estado" && limpo && !/^[A-Za-z]{2}$/.test(limpo)) throw erroConta(400, "UF inválida.");
    if (limpo) set[campo] = campo === "estado" ? limpo.toUpperCase() : limpo;
    else if (campo !== "nomeResponsavel") unset[campo] = 1;
  }
  if (!Object.keys(set).length && !Object.keys(unset).length) throw erroConta(400, "Nenhuma alteração informada.");
  await Usuario.updateOne({ _id: req.usuario._id }, { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  await registrarEvento({ tipo: "perfil_atualizado", usuarioId: req.usuario._id, req, detalhes: { campos: [...Object.keys(set), ...Object.keys(unset)].join(",") } });
  return res.json({ message: "Dados atualizados." });
}));

// ---------------------------------------------------------------------------
// Senha e e-mail
router.post("/senha", ...RESTRITO, contaSensivelLimiter, tratar(async (req, res) => {
  const { senhaAtual, novaSenha, confirmacaoSenha, codigo } = req.body || {};
  if (typeof novaSenha !== "string" || novaSenha !== confirmacaoSenha) {
    throw erroConta(400, "A confirmação não confere com a nova senha.", "SENHAS_DIFERENTES");
  }
  if (!(await limitar(res, `alterar-senha:${req.usuario._id}`, 5, 15 * 60 * 1000))) return undefined;
  const { token } = await alterarSenha({ usuarioId: req.usuario._id, senhaAtual, novaSenha, codigo, req });
  return res.json({ message: "Senha alterada. As outras sessões foram encerradas.", token });
}));

router.post("/email", ...RESTRITO, contaSensivelLimiter, tratar(async (req, res) => {
  if (!(await limitar(res, `alterar-email:${req.usuario._id}`, 3, 60 * 60 * 1000))) return undefined;
  const resultado = await solicitarAlteracaoEmail({ usuarioId: req.usuario._id, novoEmail: req.body?.novoEmail, senha: req.body?.senha, codigo: req.body?.codigo, req });
  return res.status(202).json({
    message: resultado.exigeConfirmacaoAntigo
      ? "Enviamos links de confirmação para o novo e para o atual endereço. A troca só é concluída após as duas confirmações."
      : "Enviamos um link de confirmação para o novo endereço. Avisamos também o e-mail atual.",
    ...resultado,
  });
}));

router.delete("/email/alteracao", ...RESTRITO, tratar(async (req, res) => {
  await cancelarAlteracaoEmail({ usuarioId: req.usuario._id, req });
  return res.json({ message: "Alteração de e-mail cancelada." });
}));

router.post("/email/verificacao", ...LIVRE, tratar(async (req, res) => {
  if (!(await limitar(res, `verificacao-email:${req.usuario._id}`, 1, 60 * 1000, "Aguarde um minuto para reenviar."))) return undefined;
  if (!(await limitar(res, `verificacao-email-hora:${req.usuario._id}`, 3, 60 * 60 * 1000, "Limite de reenvios atingido. Tente mais tarde."))) return undefined;
  const usuario = await Usuario.findById(req.usuario._id).select("email emailVerificadoEm nomeResponsavel nomeProfissional nomeFantasia");
  const resultado = await enviarVerificacaoEmail(usuario);
  if (resultado.status === "ja_verificado") return res.json({ message: "Seu e-mail já está confirmado." });
  if (resultado.status === "enviado") return res.status(202).json({ message: "Enviamos o link de confirmação para o seu e-mail." });
  return res.status(503).json({ message: "Não foi possível enviar o e-mail agora. Tente novamente mais tarde." });
}));

// ---------------------------------------------------------------------------
// Sessões
router.get("/sessoes", ...RESTRITO, tratar(async (req, res) => {
  const sessoes = await listarSessoesAtivas(req.usuario._id);
  return res.json({
    sessoes: sessoes.map((sessao) => ({ ...sessao, atual: String(sessao._id) === String(req.sessaoId) })),
    sessaoAtualIdentificada: Boolean(req.sessaoId),
  });
}));

router.delete("/sessoes/:id", ...RESTRITO, validateObjectIdParam(), tratar(async (req, res) => {
  const resultado = await revogarSessao(req.usuario._id, req.params.id, "encerrada_pelo_usuario");
  if (resultado.modifiedCount !== 1) throw erroConta(404, "Sessão não encontrada.");
  await registrarEvento({ tipo: "sessao_encerrada", usuarioId: req.usuario._id, req, detalhes: { sessaoId: req.params.id } });
  return res.json({ message: "Sessão encerrada.", atual: String(req.params.id) === String(req.sessaoId) });
}));

router.post("/sessoes/encerrar-outras", ...RESTRITO, tratar(async (req, res) => {
  // Tokens antigos (sem sessão) também são invalidados: a sessão atual recebe novo token.
  const resultado = await revogarSessoes(req.usuario._id, "encerradas_pelo_usuario", { exceto: req.sessaoId || null });
  let token = null;
  if (!req.sessaoId) {
    await Usuario.updateOne({ _id: req.usuario._id }, { $inc: { tokenVersion: 1 } });
  } else {
    const usuario = await Usuario.findOneAndUpdate({ _id: req.usuario._id }, { $inc: { tokenVersion: 1 } }, { returnDocument: "after" });
    await revogarSessao(req.usuario._id, req.sessaoId, "substituida");
    token = (await iniciarSessao(usuario, req, { mfa: Boolean(usuario.mfa?.ativo) })).token;
  }
  await registrarEvento({ tipo: "sessoes_encerradas", usuarioId: req.usuario._id, req, detalhes: { quantidade: resultado.modifiedCount } });
  return res.json({ message: "As outras sessões foram encerradas.", token });
}));

router.get("/seguranca/eventos", ...RESTRITO, tratar(async (req, res) => {
  const eventos = await listarEventosDoUsuario(req.usuario._id, 50);
  return res.json({ eventos: eventos.map(({ tipo, em, ip, dispositivo, atorId }) => ({ tipo, em, ip, dispositivo, porAdministrador: Boolean(atorId) })) });
}));

// ---------------------------------------------------------------------------
// Autenticação em dois fatores (livre: necessária quando o 2FA é obrigatório)
router.post("/2fa/iniciar", ...LIVRE, contaSensivelLimiter, tratar(async (req, res) => res.json(await iniciarMfa({ usuarioId: req.usuario._id, senha: req.body?.senha, req }))));
router.post("/2fa/confirmar", ...LIVRE, contaSensivelLimiter, tratar(async (req, res) => {
  if (!(await limitar(res, `mfa-confirmar:${req.usuario._id}`, 10, 15 * 60 * 1000))) return undefined;
  return res.json(await confirmarMfa({ usuarioId: req.usuario._id, codigo: req.body?.codigo, req }));
}));
router.post("/2fa/desativar", ...RESTRITO, contaSensivelLimiter, tratar(async (req, res) => {
  if (!(await limitar(res, `mfa-desativar:${req.usuario._id}`, 5, 15 * 60 * 1000))) return undefined;
  await desativarMfa({ usuarioId: req.usuario._id, senha: req.body?.senha, codigo: req.body?.codigo, req });
  return res.json({ message: "Autenticação em dois fatores desativada." });
}));
router.post("/2fa/codigos-recuperacao", ...RESTRITO, contaSensivelLimiter, tratar(async (req, res) => {
  if (!(await limitar(res, `mfa-codigos:${req.usuario._id}`, 5, 15 * 60 * 1000))) return undefined;
  return res.json(await regenerarCodigosRecuperacao({ usuarioId: req.usuario._id, senha: req.body?.senha, codigo: req.body?.codigo, req }));
}));

// ---------------------------------------------------------------------------
// Documentos legais e aceites
router.get("/documentos/pendentes", ...LIVRE, tratar(async (req, res) => {
  const requisitos = await obterRequisitosAceite();
  const pendentes = pendenciasDeAceite(req.usuario, requisitos, { ignorarObrigatoriedade: true });
  const documentos = await Promise.all(pendentes.map(async (pendente) => {
    const documento = await obterVigente(pendente.tipo);
    return documento && {
      id: documento._id,
      tipo: documento.tipo,
      titulo: documento.titulo,
      versao: documento.versao,
      conteudo: documento.conteudo,
      resumoAlteracoes: documento.resumoAlteracoes,
      vigenciaEm: documento.vigenciaEm,
      hashConteudo: documento.hashConteudo,
      manifestacao: TIPOS_DOCUMENTO[documento.tipo].manifestacao,
    };
  }));
  return res.json({ obrigatorio: requisitos.aceiteObrigatorio, documentos: documentos.filter(Boolean) });
}));

router.post("/aceites", ...LIVRE, tratar(async (req, res) => {
  const enviados = Array.isArray(req.body?.manifestacoes) ? req.body.manifestacoes.slice(0, 5) : [];
  const manifestacoes = enviados
    .filter((item) => item && typeof item === "object" && typeof item.tipo === "string" && typeof item.documentoId === "string")
    .map((item) => ({ tipo: item.tipo, documentoId: item.documentoId, confirmado: item.confirmado === true }));
  if (!manifestacoes.length) throw erroConta(400, "Nenhum documento informado.");
  const registrados = await registrarManifestacoes({
    usuario: req.usuario,
    manifestacoes,
    req,
    origem: req.body?.origem === "minha_conta" ? "minha_conta" : "tela_atualizacao",
    sessaoId: req.sessaoId || null,
  });
  await registrarEvento({ tipo: "aceite_registrado", usuarioId: req.usuario._id, req, detalhes: { documentos: registrados.map((r) => `${r.tipo}@${r.versao}`).join(",") } });
  return res.status(201).json({ registrados });
}));

router.get("/aceites", ...LIVRE, tratar(async (req, res) => {
  const aceites = await AceiteDocumento.find({ usuarioId: req.usuario._id })
    .sort({ registradoEm: -1 })
    .limit(100)
    .select("tipoDocumento versao manifestacao origem registradoEm hashDocumento")
    .lean();
  return res.json({ aceites });
}));

// ---------------------------------------------------------------------------
// Consentimentos opcionais
router.get("/consentimentos", ...LIVRE, tratar(async (req, res) => res.json(await consentimentosAtuais(req.usuario._id))));
router.post("/consentimentos", ...LIVRE, tratar(async (req, res) => {
  if (!(await limitar(res, `consentimento:${req.usuario._id}`, 30, 60 * 60 * 1000))) return undefined;
  await registrarConsentimento({ usuarioId: req.usuario._id, finalidade: req.body?.finalidade, concedido: req.body?.concedido, origem: req.body?.origem, req });
  return res.status(201).json({ message: "Preferência registrada." });
}));

// ---------------------------------------------------------------------------
// Direitos do titular
router.get("/privacidade/solicitacoes", ...LIVRE, tratar(async (req, res) => res.json({ solicitacoes: await listarSolicitacoesDoUsuario(req.usuario._id) })));

router.post("/privacidade/solicitacoes", ...LIVRE, tratar(async (req, res) => {
  if (!(await limitar(res, `lgpd-conta:${req.usuario._id}`, 5, 24 * 60 * 60 * 1000, "Limite diário de solicitações atingido."))) return undefined;
  const usuario = await Usuario.findById(req.usuario._id).select("email nomeResponsavel nomeProfissional");
  const solicitacao = await abrirSolicitacaoDaConta({ usuario, categoria: req.body?.categoria, descricao: req.body?.descricao, req });
  return res.status(201).json({ protocolo: solicitacao.protocolo, prazoEm: solicitacao.prazoEm });
}));

router.post("/privacidade/solicitacoes/:id/cancelar", ...LIVRE, validateObjectIdParam(), tratar(async (req, res) => {
  await cancelarSolicitacaoDoUsuario({ usuarioId: req.usuario._id, id: req.params.id, req });
  return res.json({ message: "Solicitação cancelada." });
}));

// Confirmação simplificada e imediata (LGPD, art. 19, I).
router.get("/privacidade/confirmacao", ...LIVRE, tratar(async (req, res) => res.json(await confirmacaoSimplificada(req.usuario._id))));

router.get("/privacidade/exportacao", ...LIVRE, tratar(async (req, res) => {
  if (!(await limitar(res, `exportacao:${req.usuario._id}`, 5, 60 * 60 * 1000))) return undefined;
  const dados = await exportarDadosDoUsuario(req.usuario._id);
  await registrarEvento({ tipo: "dados_exportados", usuarioId: req.usuario._id, req });
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="meus-dados-central-atual-pet-${new Date().toISOString().slice(0, 10)}.json"`);
  res.setHeader("Cache-Control", "no-store");
  return res.send(JSON.stringify(dados, null, 2));
}));

// ---------------------------------------------------------------------------
// Encerramento de conta
router.get("/encerramento", ...RESTRITO, tratar(async (req, res) => {
  const solicitacao = await SolicitacaoTitular.findOne({ usuarioId: req.usuario._id, categoria: "encerramento_conta" })
    .sort({ criadaEm: -1 })
    .select("protocolo status abertaEm prazoEm resposta encerradaEm")
    .lean();
  return res.json({ solicitacao });
}));

router.post("/encerramento", ...RESTRITO, contaSensivelLimiter, tratar(async (req, res) => {
  if (req.body?.confirmacao !== "ENCERRAR MINHA CONTA") throw erroConta(400, "Digite ENCERRAR MINHA CONTA para confirmar.");
  if (!(await limitar(res, `encerramento:${req.usuario._id}`, 3, 60 * 60 * 1000))) return undefined;
  const usuario = await exigirReautenticacao(req.usuario._id, { senha: req.body?.senha, codigo: req.body?.codigo });
  const solicitacao = await solicitarEncerramento({ usuario, motivo: req.body?.motivo, req });
  return res.status(201).json({ protocolo: solicitacao.protocolo, status: solicitacao.status, prazoEm: solicitacao.prazoEm });
}));

export default router;
