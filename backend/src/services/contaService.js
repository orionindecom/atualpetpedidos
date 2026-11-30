import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import crypto from "node:crypto";
import { consumirLimite } from "./limiteDistribuidoService.js";
import { configEmail, configMfa, configSenha, configTokens, urlPublicaApp } from "../config/seguranca.js";
import Usuario from "../models/Usuario.js";
import { cadastroExternoBloqueiaAcesso } from "../utils/userAccess.js";
import { conferirSenha, gerarHashSenha } from "../utils/senhaHash.js";
import { hasPermission } from "../utils/permissions.js";
import { emailFormatoValido, mascararEmail, normalizarEmail } from "../utils/seguranca.js";
import { enviarEmail } from "./email/emailService.js";
import { registrarEvento } from "./eventoSegurancaService.js";
import { validarNovaSenha } from "./senhaPolicyService.js";
import { consultarToken, consumirToken, emitirToken, invalidarTokensPorReferencia } from "./tokenSegurancaService.js";
import { getJwtSecret, iniciarSessao, invalidarTokensPendentes, revogarSessoes, revogarTodasAsSessoes } from "./sessaoService.js";
import {
  cifrarSegredo,
  decifrarSegredo,
  gerarCodigosRecuperacao,
  gerarSegredoTotp,
  hashCodigoRecuperacao,
  mfaDisponivel,
  montarUriOtpauth,
  verificarTotp,
} from "./totpService.js";

// Regras de negócio da segurança da conta: recuperação e alteração de senha,
// verificação e alteração de e-mail, reautenticação e 2FA.

export const erroConta = (status, message, code) => Object.assign(new Error(message), { status, code });

const MINUTO_MS = 60 * 1000;
const HORA_MS = 60 * MINUTO_MS;

// Hash fictício (mesmo custo das senhas reais) para igualar o tempo de resposta
// quando a conta não existe.
const HASH_FICTICIO = "$2b$12$Z7JdUGwduj0V1BrvRXtFkeA45E5fCZaXUwkIpEdrtP285hAt5J5fa";
export const compararSenhaTempoConstante = async (senha, hash) => {
  const resultado = await conferirSenha(typeof senha === "string" ? senha : "", hash || HASH_FICTICIO);
  return Boolean(hash) && resultado;
};

const contatoSuporte = () => configEmail().contatoSuporte || "";
const nomeExibicao = (usuario) => usuario?.nomeResponsavel || usuario?.nomeProfissional || usuario?.nomeFantasia || "";
const link = (caminho, token) => `${urlPublicaApp()}${caminho}#token=${encodeURIComponent(token)}`;

// Perfis com acesso privilegiado exigem confirmação também pelo e-mail anterior.
export const contaPrivilegiada = (usuario) => (
  ["admin", "comercial"].includes(usuario?.tipo) ||
  hasPermission(usuario, "usuarios") ||
  hasPermission(usuario, "privacidade")
);

export const contaElegivelParaCredenciais = (usuario) => Boolean(
  usuario &&
  usuario.ativo !== false &&
  !usuario.encerradaEm &&
  !cadastroExternoBloqueiaAcesso(usuario)
);

// ---------------------------------------------------------------------------
// Reautenticação (senha atual e, se ativo, segundo fator).
export const carregarUsuarioComSegredos = (usuarioId) => Usuario.findById(usuarioId)
  .select("+mfa.segredoCifrado +mfa.ultimoPasso +mfa.codigosRecuperacao");

export const verificarSegundoFator = async (usuario, codigo) => {
  if (!usuario?.mfa?.ativo) return { ok: true, metodo: null };
  const valor = typeof codigo === "string" ? codigo.trim() : "";
  if (/^\d{6}$/.test(valor)) {
    let segredo;
    try {
      segredo = decifrarSegredo(usuario.mfa.segredoCifrado);
    } catch {
      return { ok: false };
    }
    const passo = verificarTotp(segredo, valor, { ultimoPassoUsado: usuario.mfa.ultimoPasso ?? null });
    if (passo === null) return { ok: false };
    // Marca o passo como usado de forma atômica (impede reutilização simultânea).
    const resultado = await Usuario.updateOne(
      { _id: usuario._id, $or: [{ "mfa.ultimoPasso": { $lt: passo } }, { "mfa.ultimoPasso": null }, { "mfa.ultimoPasso": { $exists: false } }] },
      { $set: { "mfa.ultimoPasso": passo } }
    );
    return { ok: resultado.modifiedCount === 1, metodo: "totp" };
  }
  if (valor.replace(/[^A-Za-z0-9]/g, "").length === 10) {
    const hash = hashCodigoRecuperacao(valor);
    const resultado = await Usuario.updateOne(
      { _id: usuario._id, "mfa.codigosRecuperacao": hash },
      { $pull: { "mfa.codigosRecuperacao": hash } }
    );
    if (resultado.modifiedCount === 1) {
      await registrarEvento({ tipo: "mfa_codigo_recuperacao_usado", usuarioId: usuario._id });
      return { ok: true, metodo: "recuperacao" };
    }
  }
  return { ok: false };
};

export const exigirReautenticacao = async (usuarioId, { senha, codigo }) => {
  const usuario = await carregarUsuarioComSegredos(usuarioId);
  if (!usuario) throw erroConta(401, "Sessão expirada");
  const senhaOk = await compararSenhaTempoConstante(senha, usuario.senha);
  if (!senhaOk) throw erroConta(403, "Senha atual incorreta.", "REAUTENTICACAO_FALHOU");
  if (usuario.mfa?.ativo) {
    const segundo = await verificarSegundoFator(usuario, codigo);
    if (!segundo.ok) throw erroConta(403, "Código de verificação inválido.", "MFA_INVALIDO");
  }
  return usuario;
};

// ---------------------------------------------------------------------------
// Recuperação de senha
export const solicitarRecuperacaoSenha = async (emailInformado, req) => {
  const email = normalizarEmail(emailInformado);
  if (!emailFormatoValido(email)) return { enviado: false };
  const usuario = await Usuario.findOne({ email }).select("_id email nomeResponsavel nomeProfissional nomeFantasia tipo statusCadastro ativo encerradaEm");
  if (!contaElegivelParaCredenciais(usuario)) return { enviado: false };

  const minutos = configTokens().resetSenhaMinutos;
  const { token, registro } = await emitirToken({ tipo: "reset_senha", usuarioId: usuario._id, validadeMs: minutos * MINUTO_MS });
  await registrarEvento({ tipo: "senha_recuperacao_solicitada", usuarioId: usuario._id, req });
  const envio = await enviarEmail({
    tipo: "reset_senha",
    para: usuario.email,
    usuarioId: usuario._id,
    chaveIdempotencia: `reset-senha/${registro._id}`,
    dados: { nome: nomeExibicao(usuario), url: link("/redefinir-senha", token), minutos },
  });
  return { enviado: envio.status === "enviado", status: envio.status };
};

export const validarTokenRecuperacao = async (token) => {
  const registro = await consultarToken("reset_senha", token);
  if (!registro) return null;
  const usuario = await Usuario.findById(registro.usuarioId).select("tipo statusCadastro ativo encerradaEm");
  return contaElegivelParaCredenciais(usuario) ? { expiraEm: registro.expiraEm } : null;
};

export const redefinirSenha = async ({ token, novaSenha, req }) => {
  const registro = await consultarToken("reset_senha", token);
  if (!registro) throw erroConta(400, "Link inválido ou expirado. Solicite uma nova redefinição.", "TOKEN_INVALIDO");
  const usuario = await Usuario.findById(registro.usuarioId).select("email nomeResponsavel nomeProfissional nomeFantasia tipo statusCadastro ativo encerradaEm emailVerificadoEm");
  if (!contaElegivelParaCredenciais(usuario)) {
    await consumirToken("reset_senha", token);
    throw erroConta(400, "Link inválido ou expirado. Solicite uma nova redefinição.", "TOKEN_INVALIDO");
  }
  const politica = await validarNovaSenha(novaSenha, { email: usuario.email, nome: nomeExibicao(usuario) });
  if (!politica.valida) throw erroConta(400, politica.mensagem, "SENHA_FRACA");

  // Consumo atômico: em requisições simultâneas, só uma redefine a senha.
  const consumido = await consumirToken("reset_senha", token);
  if (!consumido) throw erroConta(400, "Link inválido ou expirado. Solicite uma nova redefinição.", "TOKEN_INVALIDO");

  const agora = new Date();
  const senhaHash = await gerarHashSenha(novaSenha, configSenha().bcryptCusto);
  await Usuario.updateOne(
    { _id: usuario._id },
    {
      $set: {
        senha: senhaHash,
        senhaAlteradaEm: agora,
        // Abrir o link recebido comprova o controle da caixa postal.
        ...(usuario.emailVerificadoEm ? {} : { emailVerificadoEm: agora }),
      },
      $inc: { tokenVersion: 1 },
    }
  );
  await revogarSessoes(usuario._id, "senha_redefinida");
  await invalidarTokensPendentes(usuario._id, ["reset_senha"]);
  await registrarEvento({ tipo: "senha_redefinida", usuarioId: usuario._id, req });
  await enviarEmail({
    tipo: "senha_redefinida",
    para: usuario.email,
    usuarioId: usuario._id,
    chaveIdempotencia: `senha-redefinida/${consumido._id}`,
    dados: { nome: nomeExibicao(usuario), em: agora, contato: contatoSuporte() },
  });
  // Não autentica automaticamente: o usuário entra novamente com a nova senha.
  return { ok: true };
};

// ---------------------------------------------------------------------------
// Alteração de senha (usuário autenticado)
export const alterarSenha = async ({ usuarioId, senhaAtual, novaSenha, codigo, req }) => {
  const usuario = await exigirReautenticacao(usuarioId, { senha: senhaAtual, codigo });
  if (await conferirSenha(typeof novaSenha === "string" ? novaSenha : "", usuario.senha)) {
    throw erroConta(400, "A nova senha deve ser diferente da atual.", "SENHA_REPETIDA");
  }
  const politica = await validarNovaSenha(novaSenha, { email: usuario.email, nome: nomeExibicao(usuario) });
  if (!politica.valida) throw erroConta(400, politica.mensagem, "SENHA_FRACA");
  const agora = new Date();
  const senhaHash = await gerarHashSenha(novaSenha, configSenha().bcryptCusto);
  const atualizado = await Usuario.findOneAndUpdate(
    { _id: usuario._id },
    { $set: { senha: senhaHash, senhaAlteradaEm: agora }, $inc: { tokenVersion: 1 } },
    { returnDocument: "after" }
  );
  await revogarSessoes(usuario._id, "senha_alterada");
  await invalidarTokensPendentes(usuario._id, ["reset_senha"]);
  // A sessão atual continua com um novo token; as demais são encerradas.
  const sessao = await iniciarSessao(atualizado, req, { mfa: Boolean(usuario.mfa?.ativo) });
  await registrarEvento({ tipo: "senha_alterada", usuarioId: usuario._id, req });
  await enviarEmail({
    tipo: "senha_alterada",
    para: usuario.email,
    usuarioId: usuario._id,
    chaveIdempotencia: `senha-alterada/${usuario._id}/${agora.getTime()}`,
    dados: { nome: nomeExibicao(usuario), em: agora, contato: contatoSuporte() },
  });
  return { token: sessao.token };
};

// ---------------------------------------------------------------------------
// Verificação de e-mail
export const enviarVerificacaoEmail = async (usuario) => {
  if (usuario.emailVerificadoEm) return { status: "ja_verificado" };
  if (mongoose.connection.readyState !== 1) return { status: "falhou" };
  const horas = configTokens().verificacaoEmailHoras;
  const { token, registro } = await emitirToken({
    tipo: "verificacao_email",
    usuarioId: usuario._id,
    validadeMs: horas * HORA_MS,
    dados: { email: usuario.email },
  });
  const envio = await enviarEmail({
    tipo: "verificacao_email",
    para: usuario.email,
    usuarioId: usuario._id,
    chaveIdempotencia: `verificacao-email/${registro._id}`,
    dados: { nome: nomeExibicao(usuario), url: `${urlPublicaApp()}/confirmar-email?acao=verificar#token=${encodeURIComponent(token)}`, horas },
  });
  return { status: envio.status };
};

export const confirmarVerificacaoEmail = async ({ token, req }) => {
  const registro = await consumirToken("verificacao_email", token);
  if (!registro) throw erroConta(400, "Link inválido ou expirado.", "TOKEN_INVALIDO");
  // Só confirma se o e-mail da conta ainda for o mesmo que recebeu o link.
  const resultado = await Usuario.updateOne(
    { _id: registro.usuarioId, email: registro.dados?.email, emailVerificadoEm: null },
    { $set: { emailVerificadoEm: new Date() } }
  );
  if (resultado.matchedCount === 1) await registrarEvento({ tipo: "email_verificado", usuarioId: registro.usuarioId, req });
  return { ok: true };
};

// ---------------------------------------------------------------------------
// Alteração de e-mail
const TIPOS_ALTERACAO = ["confirmacao_novo_email", "confirmacao_email_antigo", "cancelamento_alteracao_email"];

export const solicitarAlteracaoEmail = async ({ usuarioId, novoEmail, senha, codigo, req }) => {
  const email = normalizarEmail(novoEmail);
  if (!emailFormatoValido(email)) throw erroConta(400, "Informe um e-mail válido.", "EMAIL_INVALIDO");
  const usuario = await exigirReautenticacao(usuarioId, { senha, codigo });
  if (email === usuario.email) throw erroConta(400, "O novo e-mail é igual ao atual.", "EMAIL_IGUAL");
  if (await Usuario.exists({ email })) throw erroConta(409, "Este e-mail não está disponível.", "EMAIL_INDISPONIVEL");

  const horas = configTokens().alteracaoEmailHoras;
  const agora = new Date();
  const exigeConfirmacaoAntigo = contaPrivilegiada(usuario);
  await Usuario.updateOne({ _id: usuario._id }, {
    $set: {
      alteracaoEmail: {
        novoEmail: email,
        solicitadaEm: agora,
        expiraEm: new Date(agora.getTime() + horas * HORA_MS),
        exigeConfirmacaoAntigo,
        novoConfirmadoEm: null,
        antigoConfirmadoEm: null,
      },
    },
  });
  await invalidarTokensPendentes(usuario._id, TIPOS_ALTERACAO);

  const validadeMs = horas * HORA_MS;
  const dadosToken = { novoEmail: email, emailAnterior: usuario.email, solicitadaEm: agora.toISOString() };
  const novo = await emitirToken({ tipo: "confirmacao_novo_email", usuarioId: usuario._id, validadeMs, dados: dadosToken, invalidarAnteriores: false });
  const cancelamento = await emitirToken({ tipo: "cancelamento_alteracao_email", usuarioId: usuario._id, validadeMs, dados: dadosToken, invalidarAnteriores: false });
  const urlCancelamento = `${urlPublicaApp()}/confirmar-email?acao=cancelar#token=${encodeURIComponent(cancelamento.token)}`;
  const nome = nomeExibicao(usuario);

  await enviarEmail({
    tipo: "confirmacao_novo_email",
    para: email,
    usuarioId: usuario._id,
    chaveIdempotencia: `email-novo/${novo.registro._id}`,
    dados: { nome, url: `${urlPublicaApp()}/confirmar-email?acao=novo#token=${encodeURIComponent(novo.token)}`, horas },
  });
  if (exigeConfirmacaoAntigo) {
    const antigo = await emitirToken({ tipo: "confirmacao_email_antigo", usuarioId: usuario._id, validadeMs, dados: dadosToken, invalidarAnteriores: false });
    await enviarEmail({
      tipo: "confirmacao_email_antigo",
      para: usuario.email,
      usuarioId: usuario._id,
      chaveIdempotencia: `email-antigo/${antigo.registro._id}`,
      dados: {
        nome,
        novoEmailMascarado: mascararEmail(email),
        url: `${urlPublicaApp()}/confirmar-email?acao=antigo#token=${encodeURIComponent(antigo.token)}`,
        urlCancelamento,
        horas,
      },
    });
  } else {
    await enviarEmail({
      tipo: "aviso_alteracao_email",
      para: usuario.email,
      usuarioId: usuario._id,
      chaveIdempotencia: `email-aviso/${cancelamento.registro._id}`,
      dados: { nome, novoEmailMascarado: mascararEmail(email), urlCancelamento, contato: contatoSuporte() },
    });
  }
  await registrarEvento({ tipo: "email_alteracao_solicitada", usuarioId: usuario._id, req, detalhes: { exigeConfirmacaoAntigo } });
  return { exigeConfirmacaoAntigo, expiraEm: new Date(agora.getTime() + validadeMs) };
};

const efetivarAlteracaoSeCompleta = async (usuarioId, req) => {
  const usuario = await Usuario.findById(usuarioId).select("email alteracaoEmail nomeResponsavel nomeProfissional nomeFantasia");
  const pendente = usuario?.alteracaoEmail;
  if (!pendente?.novoEmail || !pendente.novoConfirmadoEm) return { concluida: false };
  if (pendente.exigeConfirmacaoAntigo && !pendente.antigoConfirmadoEm) return { concluida: false, aguardando: "email_antigo" };
  const emailAnterior = usuario.email;
  const agora = new Date();
  try {
    // Condição sobre o e-mail atual e a alteração pendente evita corrida entre confirmações.
    const resultado = await Usuario.updateOne(
      { _id: usuarioId, email: emailAnterior, "alteracaoEmail.novoEmail": pendente.novoEmail },
      {
        $set: { email: pendente.novoEmail, emailVerificadoEm: agora },
        $unset: { alteracaoEmail: 1 },
        $inc: { tokenVersion: 1 },
      }
    );
    if (resultado.modifiedCount !== 1) return { concluida: false };
  } catch (error) {
    if (error?.code === 11000) {
      await Usuario.updateOne({ _id: usuarioId }, { $unset: { alteracaoEmail: 1 } });
      throw erroConta(409, "Este e-mail não está mais disponível. Solicite a alteração novamente com outro endereço.", "EMAIL_INDISPONIVEL");
    }
    throw error;
  }
  await revogarSessoes(usuarioId, "email_alterado");
  await invalidarTokensPendentes(usuarioId, [...TIPOS_ALTERACAO, "reset_senha", "verificacao_email"]);
  await registrarEvento({ tipo: "email_alterado", usuarioId, req, detalhes: { anterior: mascararEmail(emailAnterior), novo: mascararEmail(pendente.novoEmail) } });
  await enviarEmail({
    tipo: "email_alterado",
    para: emailAnterior,
    usuarioId,
    chaveIdempotencia: `email-alterado/${usuarioId}/${agora.getTime()}`,
    dados: { nome: nomeExibicao(usuario), novoEmailMascarado: mascararEmail(pendente.novoEmail), em: agora, contato: contatoSuporte() },
  });
  return { concluida: true };
};

export const confirmarAlteracaoEmail = async ({ acao, token, req }) => {
  const tipo = acao === "antigo" ? "confirmacao_email_antigo" : "confirmacao_novo_email";
  const registro = await consumirToken(tipo, token);
  if (!registro) throw erroConta(400, "Link inválido ou expirado.", "TOKEN_INVALIDO");
  const campo = acao === "antigo" ? "alteracaoEmail.antigoConfirmadoEm" : "alteracaoEmail.novoConfirmadoEm";
  const resultado = await Usuario.updateOne(
    {
      _id: registro.usuarioId,
      email: registro.dados?.emailAnterior,
      "alteracaoEmail.novoEmail": registro.dados?.novoEmail,
      "alteracaoEmail.expiraEm": { $gt: new Date() },
    },
    { $set: { [campo]: new Date() } }
  );
  if (resultado.matchedCount !== 1) throw erroConta(400, "Esta alteração de e-mail não está mais pendente.", "ALTERACAO_INEXISTENTE");
  return efetivarAlteracaoSeCompleta(registro.usuarioId, req);
};

export const cancelarAlteracaoEmail = async ({ token, usuarioId = null, req }) => {
  let alvo = usuarioId;
  if (!alvo) {
    const registro = await consumirToken("cancelamento_alteracao_email", token);
    if (!registro) throw erroConta(400, "Link inválido ou expirado.", "TOKEN_INVALIDO");
    alvo = registro.usuarioId;
  }
  await Usuario.updateOne({ _id: alvo }, { $unset: { alteracaoEmail: 1 } });
  await invalidarTokensPendentes(alvo, TIPOS_ALTERACAO);
  await registrarEvento({ tipo: "email_alteracao_cancelada", usuarioId: alvo, req });
  return { ok: true };
};

// ---------------------------------------------------------------------------
// Autenticação em dois fatores
export const iniciarMfa = async ({ usuarioId, senha, req }) => {
  if (!mfaDisponivel()) throw erroConta(503, "A autenticação em dois fatores ainda não está disponível neste ambiente.", "MFA_INDISPONIVEL");
  const usuario = await exigirReautenticacao(usuarioId, { senha, codigo: undefined });
  if (usuario.mfa?.ativo) throw erroConta(409, "A autenticação em dois fatores já está ativa.", "MFA_JA_ATIVO");
  const segredo = gerarSegredoTotp();
  await Usuario.updateOne({ _id: usuario._id }, { $set: { "mfa.segredoPendenteCifrado": cifrarSegredo(segredo), "mfa.pendenteCriadoEm": new Date() } });
  await registrarEvento({ tipo: "perfil_atualizado", usuarioId: usuario._id, req, detalhes: { acao: "mfa_configuracao_iniciada" } });
  return { segredo, uri: montarUriOtpauth({ segredo, conta: usuario.email, emissor: configMfa().emissor }) };
};

export const confirmarMfa = async ({ usuarioId, codigo, req }) => {
  const usuario = await Usuario.findById(usuarioId).select("+mfa.segredoPendenteCifrado +mfa.pendenteCriadoEm email nomeResponsavel nomeProfissional nomeFantasia mfa.ativo");
  const pendente = usuario?.mfa?.segredoPendenteCifrado;
  if (!pendente || !usuario.mfa.pendenteCriadoEm || Date.now() - new Date(usuario.mfa.pendenteCriadoEm).getTime() > 15 * MINUTO_MS) {
    throw erroConta(400, "A configuração expirou. Inicie novamente.", "MFA_CONFIGURACAO_EXPIRADA");
  }
  const passo = verificarTotp(decifrarSegredo(pendente), typeof codigo === "string" ? codigo.trim() : "");
  if (passo === null) throw erroConta(400, "Código inválido. Confira o horário do celular e tente novamente.", "MFA_INVALIDO");
  const codigos = gerarCodigosRecuperacao();
  const agora = new Date();
  const resultado = await Usuario.updateOne(
    { _id: usuario._id, "mfa.ativo": { $ne: true }, "mfa.segredoPendenteCifrado": pendente },
    {
      $set: {
        "mfa.ativo": true,
        "mfa.segredoCifrado": pendente,
        "mfa.ultimoPasso": passo,
        "mfa.ativadoEm": agora,
        "mfa.codigosRecuperacao": codigos.map(hashCodigoRecuperacao),
        "mfa.codigosGeradosEm": agora,
      },
      $unset: { "mfa.segredoPendenteCifrado": 1, "mfa.pendenteCriadoEm": 1 },
    }
  );
  if (resultado.modifiedCount !== 1) throw erroConta(409, "A configuração já foi concluída.", "MFA_JA_ATIVO");
  await registrarEvento({ tipo: "mfa_ativado", usuarioId: usuario._id, req });
  await enviarEmail({
    tipo: "alerta_seguranca",
    para: usuario.email,
    usuarioId: usuario._id,
    chaveIdempotencia: `mfa-ativado/${usuario._id}/${agora.getTime()}`,
    dados: { nome: nomeExibicao(usuario), descricao: "A autenticação em dois fatores foi ativada na sua conta.", em: agora, contato: contatoSuporte() },
  });
  return { codigosRecuperacao: codigos };
};

export const desativarMfa = async ({ usuarioId, senha, codigo, req }) => {
  const usuario = await exigirReautenticacao(usuarioId, { senha, codigo });
  if (!usuario.mfa?.ativo) throw erroConta(409, "A autenticação em dois fatores não está ativa.", "MFA_INATIVO");
  if (configMfa().perfisObrigatorios.includes(usuario.tipo)) {
    throw erroConta(409, "A autenticação em dois fatores é obrigatória para o seu perfil.", "MFA_OBRIGATORIO");
  }
  const agora = new Date();
  await Usuario.updateOne({ _id: usuario._id }, {
    $set: { "mfa.ativo": false },
    $unset: { "mfa.segredoCifrado": 1, "mfa.codigosRecuperacao": 1, "mfa.ultimoPasso": 1, "mfa.ativadoEm": 1, "mfa.codigosGeradosEm": 1 },
  });
  await registrarEvento({ tipo: "mfa_desativado", usuarioId: usuario._id, req });
  await enviarEmail({
    tipo: "alerta_seguranca",
    para: usuario.email,
    usuarioId: usuario._id,
    chaveIdempotencia: `mfa-desativado/${usuario._id}/${agora.getTime()}`,
    dados: { nome: nomeExibicao(usuario), descricao: "A autenticação em dois fatores foi desativada na sua conta.", em: agora, contato: contatoSuporte() },
  });
  return { ok: true };
};

export const regenerarCodigosRecuperacao = async ({ usuarioId, senha, codigo, req }) => {
  const usuario = await exigirReautenticacao(usuarioId, { senha, codigo });
  if (!usuario.mfa?.ativo) throw erroConta(409, "A autenticação em dois fatores não está ativa.", "MFA_INATIVO");
  const codigos = gerarCodigosRecuperacao();
  await Usuario.updateOne({ _id: usuario._id }, { $set: { "mfa.codigosRecuperacao": codigos.map(hashCodigoRecuperacao), "mfa.codigosGeradosEm": new Date() } });
  await registrarEvento({ tipo: "mfa_codigos_regenerados", usuarioId: usuario._id, req });
  return { codigosRecuperacao: codigos };
};

// Recuperação administrativa: remove o 2FA de quem perdeu o autenticador e os códigos.
export const METODOS_CONFIRMACAO_IDENTIDADE = Object.freeze({
  videochamada: "Videochamada com documento",
  presencial: "Presencialmente, com documento",
  contato_contrato: "Contato do responsável registrado em contrato",
  outro_registrado: "Outro (descrito na justificativa)",
});

// Recuperação administrativa: remove o 2FA de quem perdeu o autenticador e os códigos.
// Proteções contra bypass do segundo fator:
// - nunca para a própria conta; uma redefinição por conta a cada 24 h;
// - conta privilegiada (admin/comercial/gestão de usuários ou privacidade) só por
//   administrador que esteja, ele próprio, com 2FA ativo;
// - remove segredo e TODOS os códigos de recuperação, revoga sessões e avisa o titular;
// - a conta não ganha acesso: o titular ainda precisa da senha (ou de "Esqueci minha senha").
export const redefinirMfaPorAdministrador = async ({ adminId, alvoId, motivo, metodo, req }) => {
  if (String(adminId) === String(alvoId)) throw erroConta(409, "Peça a outro administrador para redefinir o seu 2FA.", "AUTO_REDEFINICAO");
  if (!Object.hasOwn(METODOS_CONFIRMACAO_IDENTIDADE, metodo)) throw erroConta(400, "Informe como a identidade do titular foi confirmada.");
  const [ator, alvo] = await Promise.all([
    Usuario.findById(adminId).select("tipo ativo permissoes mfa.ativo"),
    Usuario.findById(alvoId).select("email tipo permissoes nomeResponsavel nomeProfissional nomeFantasia mfa.ativo ativo encerradaEm"),
  ]);
  if (!alvo || alvo.encerradaEm) throw erroConta(404, "Usuário não encontrado.");
  if (!alvo.mfa?.ativo) throw erroConta(409, "O usuário não possui 2FA ativo.", "MFA_INATIVO");
  if (contaPrivilegiada(alvo) && (ator?.tipo !== "admin" || !ator.mfa?.ativo)) {
    throw erroConta(403, "Contas privilegiadas só podem ter o 2FA redefinido por um administrador com 2FA ativo.", "MFA_ATOR_EXIGIDO");
  }
  const janela = await consumirLimite(`mfa-reset-admin:${alvo._id}`, { max: 1, janelaMs: 24 * 60 * 60 * 1000 });
  if (!janela.permitido) throw erroConta(429, "O 2FA desta conta já foi redefinido nas últimas 24 horas.", "MFA_RESET_RECENTE");
  const agora = new Date();
  await Usuario.updateOne({ _id: alvo._id }, {
    $set: { "mfa.ativo": false },
    $unset: { "mfa.segredoCifrado": 1, "mfa.codigosRecuperacao": 1, "mfa.ultimoPasso": 1, "mfa.ativadoEm": 1, "mfa.codigosGeradosEm": 1 },
  });
  await revogarTodasAsSessoes(alvo._id, "mfa_redefinido_admin");
  await registrarEvento({ tipo: "mfa_redefinido_admin", categoria: "admin", usuarioId: alvo._id, atorId: adminId, req, detalhes: { motivo: String(motivo || "").slice(0, 300), metodo, contaPrivilegiada: contaPrivilegiada(alvo) } });
  await enviarEmail({
    tipo: "alerta_seguranca",
    para: alvo.email,
    usuarioId: alvo._id,
    chaveIdempotencia: `mfa-redefinido/${alvo._id}/${agora.getTime()}`,
    dados: { nome: nomeExibicao(alvo), descricao: "Um administrador removeu a autenticação em dois fatores da sua conta e invalidou os códigos de recuperação anteriores. Se você não pediu isso, altere sua senha e fale com o suporte imediatamente. Configure o 2FA novamente no próximo acesso.", em: agora, contato: contatoSuporte() },
  });
  return { ok: true };
};

// ---------------------------------------------------------------------------
// Desafio de 2FA no login: token curto, de propósito único (não é token de acesso).
const PROPOSITO_MFA = "mfa_login";

export const emitirDesafioMfa = (usuario) => jwt.sign(
  { purpose: PROPOSITO_MFA, uid: String(usuario._id), tv: usuario.tokenVersion ?? 0, jti: crypto.randomUUID() },
  getJwtSecret(),
  { expiresIn: "5m", algorithm: "HS256" }
);

export const lerDesafioMfa = (desafio) => {
  try {
    const payload = jwt.verify(String(desafio || ""), getJwtSecret(), { algorithms: ["HS256"] });
    return payload?.purpose === PROPOSITO_MFA ? payload : null;
  } catch {
    return null;
  }
};
