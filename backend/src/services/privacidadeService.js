import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { configPrivacidade, configTokens, urlPublicaApp } from "../config/seguranca.js";
import Pedido from "../models/Pedido.js";
import Usuario from "../models/Usuario.js";
import ProgressoTreinamento from "../models/ProgressoTreinamento.js";
import NatalParticipacao from "../models/NatalParticipacao.js";
import {
  AceiteDocumento,
  CATEGORIAS_SOLICITACAO,
  Consentimento,
  ContadorProtocolo,
  FINALIDADES_CONSENTIMENTO,
  SolicitacaoTitular,
  STATUS_FINAIS_SOLICITACAO,
  STATUS_SOLICITACAO,
} from "../models/privacidade.js";
import { EventoSeguranca, Sessao } from "../models/seguranca.js";
import { emailFormatoValido, normalizarEmail } from "../utils/seguranca.js";
import { enviarEmail } from "./email/emailService.js";
import { registrarEvento } from "./eventoSegurancaService.js";
import { consumirToken, emitirToken } from "./tokenSegurancaService.js";
import { invalidarTokensPendentes, revogarTodasAsSessoes } from "./sessaoService.js";
import { erroConta } from "./contaService.js";

// Atendimento aos titulares (LGPD, art. 18), exportação de dados e encerramento de conta.

const DIA_MS = 24 * 60 * 60 * 1000;
const HORA_MS = 60 * 60 * 1000;
const STATUS_PEDIDO_ABERTO = ["aguardando_aprovacao", "aprovado", "novo", "em_analise", "separando", "separado", "faturado", "enviado"];

const gerarProtocolo = async () => {
  const ano = new Date().getFullYear();
  const contador = await ContadorProtocolo.findOneAndUpdate(
    { _id: `LGPD-${ano}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", lean: true }
  );
  return `LGPD-${ano}-${String(contador.seq).padStart(6, "0")}`;
};

const calcularPrazo = (categoria, inicio = new Date()) => {
  const meta = CATEGORIAS_SOLICITACAO[categoria];
  const dias = meta.prazo === "legal" ? meta.dias : configPrivacidade().prazoInternoDias;
  return new Date(inicio.getTime() + dias * DIA_MS);
};

const textoCurto = (valor, maximo) => (typeof valor === "string" ? valor.trim().slice(0, maximo) : "");

export const validarDadosSolicitacao = ({ categoria, descricao }) => {
  if (!Object.hasOwn(CATEGORIAS_SOLICITACAO, categoria)) return "Selecione o tipo de solicitação.";
  const texto = textoCurto(descricao, 4000);
  if (texto.length < 10) return "Descreva a solicitação com pelo menos 10 caracteres.";
  return null;
};

const notificarAbertura = (solicitacao) => enviarEmail({
  tipo: solicitacao.categoria === "encerramento_conta" ? "encerramento_conta_solicitado" : "lgpd_solicitacao_aberta",
  para: solicitacao.solicitante.email,
  usuarioId: solicitacao.usuarioId,
  chaveIdempotencia: `lgpd-aberta/${solicitacao._id}`,
  dados: {
    nome: solicitacao.solicitante.nome,
    protocolo: solicitacao.protocolo,
    categoria: CATEGORIAS_SOLICITACAO[solicitacao.categoria].rotulo,
    prazo: solicitacao.prazoEm,
  },
});

// ---------------------------------------------------------------------------
// Solicitação aberta por usuário autenticado (identidade = sessão + e-mail da conta).
export const abrirSolicitacaoDaConta = async ({ usuario, categoria, descricao, req }) => {
  const erro = validarDadosSolicitacao({ categoria, descricao });
  if (erro) throw erroConta(400, erro);
  if (categoria === "encerramento_conta") throw erroConta(400, "Use a área Encerramento de conta.");
  const agora = new Date();
  const solicitacao = await SolicitacaoTitular.create({
    protocolo: await gerarProtocolo(),
    origem: "conta",
    usuarioId: usuario._id,
    solicitante: { nome: usuario.nomeResponsavel || usuario.nomeProfissional || "Titular", email: usuario.email, relacao: "usuario" },
    identidadeVerificada: "sessao_autenticada",
    categoria,
    descricao: textoCurto(descricao, 4000),
    status: "aberta",
    abertaEm: agora,
    prazoEm: calcularPrazo(categoria, agora),
    prazoTipo: CATEGORIAS_SOLICITACAO[categoria].prazo,
    historico: [{ autorTipo: "titular", autorId: usuario._id, acao: "abertura", statusNovo: "aberta", visivelTitular: true }],
  });
  await registrarEvento({ tipo: "solicitacao_lgpd_aberta", usuarioId: usuario._id, req, detalhes: { protocolo: solicitacao.protocolo, categoria } });
  await notificarAbertura(solicitacao);
  return solicitacao;
};

// Canal público (sem conta): exige confirmação do e-mail antes de contar o prazo.
export const abrirSolicitacaoPublica = async ({ nome, email, relacao, categoria, descricao, req }) => {
  const emailNormalizado = normalizarEmail(email);
  const nomeLimpo = textoCurto(nome, 120);
  if (nomeLimpo.length < 2) throw erroConta(400, "Informe seu nome.");
  if (!emailFormatoValido(emailNormalizado)) throw erroConta(400, "Informe um e-mail válido.");
  const erro = validarDadosSolicitacao({ categoria, descricao });
  if (erro) throw erroConta(400, erro);
  if (categoria === "encerramento_conta") throw erroConta(400, "Para encerrar uma conta, entre na Central e use Minha conta. Sem acesso, escolha outra solicitação e descreva o caso.");
  const relacoes = ["usuario", "participante_campanha", "pet_shop", "representante", "outro"];
  const horas = configTokens().solicitacaoPublicaHoras;
  const solicitacao = await SolicitacaoTitular.create({
    protocolo: await gerarProtocolo(),
    origem: "canal_publico",
    solicitante: { nome: nomeLimpo, email: emailNormalizado, relacao: relacoes.includes(relacao) ? relacao : "outro" },
    identidadeVerificada: "pendente",
    categoria,
    descricao: textoCurto(descricao, 4000),
    status: "aguardando_confirmacao",
    prazoTipo: CATEGORIAS_SOLICITACAO[categoria].prazo,
    expurgarEm: new Date(Date.now() + horas * HORA_MS + 7 * DIA_MS),
    historico: [{ autorTipo: "titular", acao: "abertura_canal_publico", statusNovo: "aguardando_confirmacao" }],
  });
  const { token, registro } = await emitirToken({
    tipo: "confirmacao_solicitacao_lgpd",
    referenciaId: solicitacao._id,
    validadeMs: horas * HORA_MS,
  });
  await enviarEmail({
    tipo: "confirmacao_solicitacao_lgpd",
    para: emailNormalizado,
    chaveIdempotencia: `lgpd-confirmacao/${registro._id}`,
    dados: { nome: nomeLimpo, url: `${urlPublicaApp()}/privacidade/confirmar-solicitacao#token=${encodeURIComponent(token)}`, horas },
  });
  await registrarEvento({ tipo: "solicitacao_lgpd_aberta", categoria: "sistema", req, detalhes: { protocolo: solicitacao.protocolo, categoria, origem: "canal_publico" } });
  return { ok: true };
};

export const confirmarSolicitacaoPublica = async ({ token }) => {
  const registro = await consumirToken("confirmacao_solicitacao_lgpd", token);
  if (!registro) throw erroConta(400, "Link inválido ou expirado.", "TOKEN_INVALIDO");
  const agora = new Date();
  const atual = await SolicitacaoTitular.findOne({ _id: registro.referenciaId, status: "aguardando_confirmacao" });
  if (!atual) throw erroConta(400, "Esta solicitação já foi confirmada.", "JA_CONFIRMADA");
  const solicitacao = await SolicitacaoTitular.findOneAndUpdate(
    { _id: atual._id, status: "aguardando_confirmacao" },
    {
      $set: {
        status: "aberta",
        identidadeVerificada: "email_confirmado",
        abertaEm: agora,
        prazoEm: calcularPrazo(atual.categoria, agora),
        expurgarEm: null,
        atualizadaEm: agora,
      },
      $push: { historico: { em: agora, autorTipo: "titular", acao: "email_confirmado", statusAnterior: "aguardando_confirmacao", statusNovo: "aberta", visivelTitular: true } },
    },
    { returnDocument: "after" }
  );
  if (!solicitacao) throw erroConta(400, "Esta solicitação já foi confirmada.", "JA_CONFIRMADA");
  await notificarAbertura(solicitacao);
  return { protocolo: solicitacao.protocolo, prazoEm: solicitacao.prazoEm };
};

export const listarSolicitacoesDoUsuario = (usuarioId) => SolicitacaoTitular.find({ usuarioId })
  .sort({ criadaEm: -1 })
  .limit(100)
  .select("protocolo categoria descricao status abertaEm prazoEm prazoTipo resposta encerradaEm historico criadaEm")
  .lean()
  .then((lista) => lista.map((item) => ({
    ...item,
    historico: (item.historico || []).filter((h) => h.visivelTitular).map(({ em, acao, statusNovo, nota }) => ({ em, acao, statusNovo, nota })),
  })));

export const cancelarSolicitacaoDoUsuario = async ({ usuarioId, id, req }) => {
  const agora = new Date();
  const solicitacao = await SolicitacaoTitular.findOneAndUpdate(
    { _id: id, usuarioId, status: { $in: ["aberta", "em_analise", "aguardando_titular"] }, encerramentoContaExecutadoEm: null },
    {
      $set: { status: "cancelada", encerradaEm: agora, atualizadaEm: agora },
      $push: { historico: { em: agora, autorTipo: "titular", autorId: usuarioId, acao: "cancelamento_titular", statusNovo: "cancelada", visivelTitular: true } },
    },
    { returnDocument: "after" }
  );
  if (!solicitacao) throw erroConta(404, "Solicitação não encontrada ou já encerrada.");
  await registrarEvento({ tipo: "solicitacao_lgpd_atualizada", usuarioId, req, detalhes: { protocolo: solicitacao.protocolo, status: "cancelada" } });
  return solicitacao;
};

// ---------------------------------------------------------------------------
// Atualização administrativa
export const atualizarSolicitacaoAdmin = async ({ id, adminId, status, responsavelId, nota, resposta, notificarTitular, req }) => {
  const atual = await SolicitacaoTitular.findById(id);
  if (!atual) throw erroConta(404, "Solicitação não encontrada.");
  if (atual.status === "aguardando_confirmacao") throw erroConta(409, "A solicitação ainda não foi confirmada pelo titular.");
  if (status && !Object.hasOwn(STATUS_SOLICITACAO, status)) throw erroConta(400, "Situação inválida.");
  if (status === "aguardando_confirmacao") throw erroConta(400, "Situação inválida.");
  if (STATUS_FINAIS_SOLICITACAO.includes(atual.status) && status && status !== atual.status) {
    throw erroConta(409, "Solicitação encerrada não pode ser reaberta. Abra um novo protocolo.");
  }
  if (["concluida", "indeferida"].includes(status) && !textoCurto(resposta ?? atual.resposta, 8000)) {
    throw erroConta(400, "Informe a resposta ao titular para concluir ou indeferir.");
  }
  if (atual.categoria === "encerramento_conta" && status === "concluida" && !atual.encerramentoContaExecutadoEm) {
    throw erroConta(409, "Execute o encerramento da conta antes de concluir esta solicitação.");
  }
  const agora = new Date();
  const set = { atualizadaEm: agora };
  if (status) set.status = status;
  if (responsavelId !== undefined) set.responsavelId = responsavelId || null;
  if (typeof resposta === "string") set.resposta = textoCurto(resposta, 8000);
  if (status && STATUS_FINAIS_SOLICITACAO.includes(status)) set.encerradaEm = agora;
  const historico = {
    em: agora,
    autorId: adminId,
    autorTipo: "admin",
    acao: status && status !== atual.status ? "mudanca_status" : "anotacao",
    statusAnterior: atual.status,
    statusNovo: status || atual.status,
    nota: textoCurto(nota, 4000) || undefined,
    visivelTitular: Boolean(notificarTitular),
  };
  const solicitacao = await SolicitacaoTitular.findOneAndUpdate(
    { _id: id, status: atual.status },
    { $set: set, $push: { historico } },
    { returnDocument: "after" }
  );
  if (!solicitacao) throw erroConta(409, "A solicitação foi alterada por outra pessoa. Recarregue e tente novamente.");
  await registrarEvento({ tipo: "solicitacao_lgpd_atualizada", categoria: "admin", atorId: adminId, usuarioId: solicitacao.usuarioId, req, detalhes: { protocolo: solicitacao.protocolo, status: solicitacao.status } });
  if (notificarTitular) {
    await enviarEmail({
      tipo: "lgpd_solicitacao_atualizada",
      para: solicitacao.solicitante.email,
      usuarioId: solicitacao.usuarioId,
      chaveIdempotencia: `lgpd-atualizada/${solicitacao._id}/${agora.getTime()}`,
      dados: {
        nome: solicitacao.solicitante.nome,
        protocolo: solicitacao.protocolo,
        status: STATUS_SOLICITACAO[solicitacao.status],
        resposta: STATUS_FINAIS_SOLICITACAO.includes(solicitacao.status) ? solicitacao.resposta : "",
      },
    });
  }
  return solicitacao;
};

// ---------------------------------------------------------------------------
// Exportação dos dados do próprio titular (gerada na hora, sem arquivo armazenado).
// Não inclui senha, segredos, tokens, permissões internas de terceiros nem dados
// de outros distribuidores ou de participantes cadastrados pelo usuário.
export const exportarDadosDoUsuario = async (usuarioId) => {
  const usuario = await Usuario.findById(usuarioId)
    .select("nomeResponsavel email tipo razaoSocial nomeFantasia cnpj telefone whatsapp cidade estado nomeProfissional instagram tiktok statusCadastro aprovadoEm ativo emailVerificadoEm senhaAlteradaEm ultimoLogin createdAt updatedAt mfa.ativo mfa.ativadoEm")
    .lean();
  if (!usuario) throw erroConta(404, "Conta não encontrada.");
  const [aceites, consentimentos, solicitacoes, sessoes, eventos, pedidos, treinamentos, participacoesNatal] = await Promise.all([
    AceiteDocumento.find({ usuarioId }).sort({ registradoEm: -1 }).select("-_id tipoDocumento versao hashDocumento manifestacao origem registradoEm ip dispositivo").lean(),
    Consentimento.find({ usuarioId }).sort({ registradoEm: -1 }).select("-_id finalidade concedido versaoTexto origem registradoEm").lean(),
    SolicitacaoTitular.find({ usuarioId }).sort({ criadaEm: -1 }).select("-_id protocolo categoria status abertaEm prazoEm encerradaEm resposta").lean(),
    Sessao.find({ usuarioId }).sort({ criadaEm: -1 }).limit(100).select("-_id criadaEm ultimoUsoEm expiraEm revogadaEm navegador sistema dispositivo ip").lean(),
    EventoSeguranca.find({ usuarioId }).sort({ em: -1 }).limit(200).select("-_id tipo em ip dispositivo").lean(),
    usuario.tipo === "cliente"
      ? Pedido.find({ clienteId: usuarioId }).sort({ createdAt: -1 }).limit(1000).select("-_id numeroPedido status valorTotal createdAt").lean()
      : [],
    ProgressoTreinamento.countDocuments({ usuarioId }).catch(() => 0),
    usuario.tipo === "cliente" ? NatalParticipacao.countDocuments({ clienteId: usuarioId }).catch(() => 0) : 0,
  ]);
  return {
    geradoEm: new Date().toISOString(),
    controlador: "Atual Pet (dados de identificação no aviso da Política de Privacidade)",
    observacoes: [
      "Arquivo gerado a pedido do titular (LGPD, art. 18, II e V).",
      "Não inclui credenciais, segredos de autenticação, dados internos de segurança nem dados pessoais de terceiros.",
      "Cadastros de participantes da campanha feitos por você são dados de terceiros e aparecem apenas como total.",
    ],
    conta: { ...usuario, _id: undefined, mfa: { ativo: Boolean(usuario.mfa?.ativo), ativadoEm: usuario.mfa?.ativadoEm } },
    aceitesDeDocumentos: aceites,
    consentimentos,
    solicitacoesDePrivacidade: solicitacoes,
    sessoes,
    eventosDeSeguranca: eventos,
    pedidos,
    resumo: { treinamentosComProgresso: treinamentos, cadastrosNatalPremiadoRealizados: participacoesNatal },
  };
};

// ---------------------------------------------------------------------------
// Confirmação simplificada e imediata (LGPD, art. 19, I) para o titular autenticado.
// A declaração completa (art. 19, II) continua disponível como solicitação com prazo de 15 dias.
export const FORNECEDORES = Object.freeze([
  { nome: "Google Cloud (Google LLC)", finalidade: "Hospedagem do servidor e cofre de segredos" },
  { nome: "MongoDB Atlas (MongoDB, Inc.)", finalidade: "Banco de dados" },
  { nome: "Vercel Inc.", finalidade: "Hospedagem da interface" },
  { nome: "Cloudinary", finalidade: "Imagens e comprovantes" },
  { nome: "Resend", finalidade: "E-mails transacionais" },
  { nome: "Google (YouTube)", finalidade: "Vídeos de treinamento, somente com consentimento" },
]);

export const confirmacaoSimplificada = async (usuarioId) => {
  const usuario = await Usuario.findById(usuarioId)
    .select("tipo nomeResponsavel email telefone whatsapp cnpj razaoSocial nomeFantasia cidade estado nomeProfissional instagram tiktok createdAt mfa.ativo")
    .lean();
  if (!usuario) throw erroConta(404, "Conta não encontrada.");
  const [pedidos, sessoes, aceites, consentimentos, solicitacoes, participacoesNatal] = await Promise.all([
    usuario.tipo === "cliente" ? Pedido.countDocuments({ clienteId: usuarioId }) : 0,
    Sessao.countDocuments({ usuarioId }),
    AceiteDocumento.countDocuments({ usuarioId }),
    Consentimento.countDocuments({ usuarioId }),
    SolicitacaoTitular.countDocuments({ usuarioId }),
    usuario.tipo === "cliente" ? NatalParticipacao.countDocuments({ clienteId: usuarioId }).catch(() => 0) : 0,
  ]);
  const categorias = [
    { categoria: "Identificação e contato", presente: true, campos: ["nome", "e-mail", usuario.telefone && "telefone", usuario.whatsapp && "WhatsApp", usuario.nomeProfissional && "nome profissional", (usuario.instagram || usuario.tiktok) && "redes sociais", (usuario.cidade || usuario.estado) && "cidade/UF"].filter(Boolean), finalidade: "Cadastro, acesso e relacionamento comercial" },
    { categoria: "Dados da empresa", presente: Boolean(usuario.cnpj || usuario.razaoSocial), campos: ["razão social", "nome fantasia", "CPF/CNPJ"], finalidade: "Relação comercial e obrigações fiscais" },
    { categoria: "Credenciais", presente: true, campos: ["senha (apenas hash)", usuario.mfa?.ativo && "2FA (segredo cifrado)"].filter(Boolean), finalidade: "Segurança do acesso" },
    { categoria: "Pedidos", presente: pedidos > 0, quantidade: pedidos, finalidade: "Execução dos pedidos, faturamento e entrega" },
    { categoria: "Sessões e registros de acesso", presente: sessoes > 0, quantidade: sessoes, finalidade: "Segurança e Marco Civil da Internet (art. 15)" },
    { categoria: "Aceites de documentos", presente: aceites > 0, quantidade: aceites, finalidade: "Prova das manifestações" },
    { categoria: "Consentimentos opcionais", presente: consentimentos > 0, quantidade: consentimentos, finalidade: "Registro das suas escolhas" },
    { categoria: "Solicitações de privacidade", presente: solicitacoes > 0, quantidade: solicitacoes, finalidade: "Atendimento aos seus direitos" },
    { categoria: "Cadastros feitos por você no Natal Premiado 2026", presente: participacoesNatal > 0, quantidade: participacoesNatal, finalidade: "Campanha (dados de terceiros, não exibidos aqui)" },
  ].filter((item) => item.presente);
  return {
    formato: "simplificado",
    fundamento: "LGPD, art. 19, I",
    geradoEm: new Date().toISOString(),
    tratamentoExistente: true,
    titularDesde: usuario.createdAt,
    categorias,
    compartilhamento: FORNECEDORES,
    declaracaoCompleta: "Para a declaração completa (origem, critérios, finalidades detalhadas), abra uma solicitação: prazo de até 15 dias (art. 19, II).",
  };
};

// ---------------------------------------------------------------------------
// Consentimentos opcionais
export const registrarConsentimento = async ({ usuarioId, finalidade, concedido, origem, req }) => {
  if (!Object.hasOwn(FINALIDADES_CONSENTIMENTO, finalidade) || typeof concedido !== "boolean") {
    throw erroConta(400, "Consentimento inválido.");
  }
  const registro = await Consentimento.create({
    usuarioId,
    finalidade,
    concedido,
    versaoTexto: "1.0",
    origem: ["banner", "minha_conta", "player"].includes(origem) ? origem : "minha_conta",
  });
  await registrarEvento({ tipo: "consentimento_registrado", usuarioId, req, detalhes: { finalidade, concedido } });
  return registro;
};

export const consentimentosAtuais = async (usuarioId) => {
  const historico = await Consentimento.find({ usuarioId }).sort({ registradoEm: -1 }).limit(200).lean();
  const atuais = {};
  for (const registro of historico) {
    if (!(registro.finalidade in atuais)) atuais[registro.finalidade] = { concedido: registro.concedido, registradoEm: registro.registradoEm };
  }
  return {
    finalidades: Object.entries(FINALIDADES_CONSENTIMENTO).map(([finalidade, descricao]) => ({
      finalidade,
      descricao,
      concedido: atuais[finalidade]?.concedido ?? false,
      registradoEm: atuais[finalidade]?.registradoEm ?? null,
    })),
    historico: historico.map(({ finalidade, concedido, origem, registradoEm }) => ({ finalidade, concedido, origem, registradoEm })),
  };
};

// ---------------------------------------------------------------------------
// Encerramento de conta
export const solicitarEncerramento = async ({ usuario, motivo, req }) => {
  const aberta = await SolicitacaoTitular.exists({ usuarioId: usuario._id, categoria: "encerramento_conta", status: { $in: ["aberta", "em_analise", "aguardando_titular"] } });
  if (aberta) throw erroConta(409, "Já existe um pedido de encerramento em andamento.");
  const agora = new Date();
  const solicitacao = await SolicitacaoTitular.create({
    protocolo: await gerarProtocolo(),
    origem: "conta",
    usuarioId: usuario._id,
    solicitante: { nome: usuario.nomeResponsavel || usuario.nomeProfissional || "Titular", email: usuario.email, relacao: "usuario" },
    identidadeVerificada: "sessao_autenticada",
    categoria: "encerramento_conta",
    descricao: textoCurto(motivo, 4000) || "Encerramento de conta solicitado pelo titular.",
    status: "em_analise",
    abertaEm: agora,
    prazoEm: calcularPrazo("encerramento_conta", agora),
    prazoTipo: "interno",
    historico: [{ autorTipo: "titular", autorId: usuario._id, acao: "abertura", statusNovo: "em_analise", visivelTitular: true }],
  });
  await registrarEvento({ tipo: "encerramento_solicitado", usuarioId: usuario._id, req, detalhes: { protocolo: solicitacao.protocolo } });
  await notificarAbertura(solicitacao);
  return solicitacao;
};

// Impactos avaliados antes do encerramento (análise administrativa).
export const previaEncerramento = async (usuarioId) => {
  const usuario = await Usuario.findById(usuarioId).select("tipo ativo encerradaEm nomeResponsavel email cnpj").lean();
  if (!usuario) throw erroConta(404, "Usuário não encontrado.");
  const [pedidosAbertos, pedidosTotal, carteira, adminsAtivos, participacoesNatal] = await Promise.all([
    Pedido.countDocuments({ clienteId: usuarioId, status: { $in: STATUS_PEDIDO_ABERTO } }),
    Pedido.countDocuments({ clienteId: usuarioId }),
    Usuario.countDocuments({ vendedorResponsavelId: usuarioId }),
    Usuario.countDocuments({ tipo: "admin", ativo: true, encerradaEm: null, _id: { $ne: usuarioId } }),
    NatalParticipacao.countDocuments({ clienteId: usuarioId }).catch(() => 0),
  ]);
  const bloqueios = [];
  if (usuario.encerradaEm) bloqueios.push("A conta já foi encerrada.");
  if (pedidosAbertos > 0) bloqueios.push(`Existem ${pedidosAbertos} pedido(s) em andamento. Conclua ou cancele antes de encerrar.`);
  if (carteira > 0) bloqueios.push(`O usuário é responsável por ${carteira} cliente(s). Reatribua a carteira antes de encerrar.`);
  if (usuario.tipo === "admin" && adminsAtivos === 0) bloqueios.push("Este é o último administrador ativo.");
  const documentoCpf = /^\d{11}$/.test(String(usuario.cnpj || ""));
  return {
    tipo: usuario.tipo,
    pedidosAbertos,
    pedidosTotal,
    carteira,
    participacoesNatal,
    bloqueios,
    retencao: [
      pedidosTotal > 0 ? "Pedidos, faturamento e registros logísticos: conservados (obrigações fiscais e contratuais)." : null,
      participacoesNatal > 0 ? "Participações e cupons do Natal Premiado 2026: conservados até o fim do prazo de auditoria da campanha." : null,
      "Registros de aceite e eventos de segurança: conservados como prova e pelo prazo do Marco Civil da Internet (acesso restrito).",
      usuario.cnpj && !documentoCpf ? "Razão social e CNPJ (dados da pessoa jurídica): conservados." : null,
      documentoCpf && pedidosTotal > 0 ? "CPF: conservado por estar vinculado a pedidos (obrigação fiscal)." : null,
    ].filter(Boolean),
  };
};

/**
 * Executa o encerramento: desativa, revoga sessões e tokens e anonimiza os
 * dados pessoais elegíveis. Não exclui pedidos, participações nem registros legais.
 */
export const executarEncerramento = async ({ solicitacaoId, adminId, req }) => {
  const solicitacao = await SolicitacaoTitular.findById(solicitacaoId);
  if (!solicitacao || solicitacao.categoria !== "encerramento_conta") throw erroConta(404, "Solicitação de encerramento não encontrada.");
  if (STATUS_FINAIS_SOLICITACAO.includes(solicitacao.status)) throw erroConta(409, "A solicitação já está encerrada.");
  if (solicitacao.encerramentoContaExecutadoEm) throw erroConta(409, "O encerramento já foi executado.");
  if (String(solicitacao.usuarioId) === String(adminId)) throw erroConta(409, "Outro administrador deve executar o encerramento da sua conta.");
  const previa = await previaEncerramento(solicitacao.usuarioId);
  if (previa.bloqueios.length > 0) throw erroConta(409, previa.bloqueios.join(" "), "ENCERRAMENTO_BLOQUEADO");

  const usuario = await Usuario.findById(solicitacao.usuarioId).select("email nomeResponsavel nomeProfissional cnpj tipo");
  const emailOriginal = usuario.email;
  const nomeOriginal = usuario.nomeResponsavel || usuario.nomeProfissional;
  const sufixo = crypto.randomBytes(6).toString("hex");
  const agora = new Date();
  const documentoCpf = /^\d{11}$/.test(String(usuario.cnpj || ""));
  const unset = {
    telefone: 1, whatsapp: 1, instagram: 1, tiktok: 1, observacaoCadastro: 1, nomeProfissional: 1,
    alteracaoEmail: 1, aceitesVigentes: 1,
    "mfa.segredoCifrado": 1, "mfa.segredoPendenteCifrado": 1, "mfa.codigosRecuperacao": 1, "mfa.ultimoPasso": 1, "mfa.pendenteCriadoEm": 1,
    historicoAdministrativo: 1,
  };
  if (documentoCpf && previa.pedidosTotal === 0) unset.cnpj = 1;

  const resultado = await Usuario.updateOne(
    { _id: usuario._id, encerradaEm: null },
    {
      $set: {
        ativo: false,
        encerradaEm: agora,
        nomeResponsavel: `Titular removido ${sufixo}`,
        email: `removido.${sufixo}@anonimizado.invalid`,
        senha: await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10),
        emailVerificadoEm: null,
        "mfa.ativo": false,
        ...(["cliente", "groomer"].includes(usuario.tipo) ? { statusCadastro: "inativo" } : {}),
      },
      $unset: unset,
      $inc: { tokenVersion: 1 },
    }
  );
  if (resultado.modifiedCount !== 1) throw erroConta(409, "A conta já foi encerrada.");
  await revogarTodasAsSessoes(usuario._id, "conta_encerrada");
  await invalidarTokensPendentes(usuario._id);
  await SolicitacaoTitular.updateOne(
    { _id: solicitacao._id },
    {
      $set: {
        encerramentoContaExecutadoEm: agora,
        status: "concluida",
        encerradaEm: agora,
        atualizadaEm: agora,
        resposta: solicitacao.resposta || "Conta encerrada. Dados pessoais elegíveis eliminados ou anonimizados; registros com obrigação legal ou contratual conservados com acesso restrito.",
      },
      $push: { historico: { em: agora, autorId: adminId, autorTipo: "admin", acao: "encerramento_executado", statusAnterior: solicitacao.status, statusNovo: "concluida", visivelTitular: true } },
    }
  );
  await registrarEvento({ tipo: "conta_encerrada", categoria: "admin", atorId: adminId, usuarioId: usuario._id, req, detalhes: { protocolo: solicitacao.protocolo } });
  // A confirmação vai para o e-mail original, que deixa de existir na conta.
  await enviarEmail({
    tipo: "conta_encerrada",
    para: emailOriginal,
    chaveIdempotencia: `conta-encerrada/${solicitacao._id}`,
    dados: { nome: nomeOriginal, protocolo: solicitacao.protocolo, em: agora },
  });
  return { ok: true, retencao: previa.retencao };
};
