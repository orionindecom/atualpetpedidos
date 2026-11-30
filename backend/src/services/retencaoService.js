import crypto from "node:crypto";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import Usuario from "../models/Usuario.js";
import Pedido from "../models/Pedido.js";
import NatalParticipacao from "../models/NatalParticipacao.js";
import {
  BloqueioRetencao,
  ConfiguracaoRetencao,
  Consentimento,
  SolicitacaoTitular,
} from "../models/privacidade.js";
import { NATAL_2026 } from "../config/natalPremiado2026.js";
import { registrarEvento } from "./eventoSegurancaService.js";

// Retenção e descarte de dados pessoais.
//
// Regras de segurança:
// - nenhum prazo vem preenchido: a categoria só fica elegível depois que a empresa
//   define o prazo E marca a validação jurídica no painel (com reautenticação);
// - toda execução é simulação (dry-run) por padrão;
// - a execução real exige RETENCAO_EXECUCAO_HABILITADA=true no ambiente;
// - registros com bloqueio (processo, auditoria, pedido do titular) nunca entram;
// - cada simulação/execução é registrada em eventos_seguranca, sem dados pessoais.

const DIA_MS = 24 * 60 * 60 * 1000;
const STATUS_PEDIDO_FINAL = ["entregue", "retirado", "cancelado"];
const sufixo = () => crypto.randomBytes(6).toString("hex");

export const execucaoHabilitada = () => process.env.RETENCAO_EXECUCAO_HABILITADA === "true";

// Categorias cobertas por TTL (descarte automático já implantado).
export const CATEGORIAS_AUTOMATICAS = Object.freeze([
  { id: "sessoes", descricao: "Sessões encerradas ou expiradas", prazo: "expiração + 30 dias", fundamento: "Segurança da conta" },
  { id: "tokens", descricao: "Links de recuperação e confirmação", prazo: "expiração + 7 dias", fundamento: "Segurança da conta" },
  { id: "eventos_seguranca", descricao: "Eventos de segurança e registros de acesso", prazo: "≈13 meses (mínimo legal de 6 meses)", fundamento: "Marco Civil da Internet, art. 15; segurança" },
  { id: "emails_envios", descricao: "Registro de envios de e-mail (sem conteúdo)", prazo: "180 dias", fundamento: "Monitoramento e prova de envio" },
  { id: "contadores", descricao: "Contadores de limites e franquia", prazo: "até 35 dias", fundamento: "Operação" },
  { id: "solicitacoes_nao_confirmadas", descricao: "Solicitações públicas não confirmadas", prazo: "≈9 dias", fundamento: "Ausência de identificação do titular" },
]);

// Categorias com prazo definido pela empresa. `filtro(limite)` seleciona os
// registros mais antigos que o limite; `aplicar(ids)` anonimiza ou elimina.
export const CATEGORIAS = Object.freeze({
  cadastros_reprovados: {
    descricao: "Cadastros externos reprovados (sem pedidos)",
    dados: "Nome, e-mail, telefones, redes sociais, CPF, observações do cadastro",
    acao: "anonimizar",
    fundamento: "Sem relação contratual após a reprovação; conservar só o necessário para responder a questionamentos",
    referenciaData: "data da última atualização do cadastro",
    colecao: Usuario,
    filtro: async (limite) => ({
      tipo: { $in: ["cliente", "groomer"] },
      statusCadastro: "reprovado",
      encerradaEm: null,
      anonimizadoEm: { $exists: false },
      updatedAt: { $lt: limite },
      _id: { $nin: await Pedido.distinct("clienteId") },
    }),
    aplicar: (ids) => anonimizarUsuarios(ids),
  },
  cadastros_pendentes_abandonados: {
    descricao: "Cadastros externos pendentes nunca analisados (sem pedidos)",
    dados: "Nome, e-mail, telefones, redes sociais, CPF, observações do cadastro",
    acao: "anonimizar",
    fundamento: "Procedimento preliminar não concluído",
    referenciaData: "data do cadastro",
    colecao: Usuario,
    filtro: async (limite) => ({
      tipo: { $in: ["cliente", "groomer"] },
      statusCadastro: "pendente",
      encerradaEm: null,
      anonimizadoEm: { $exists: false },
      createdAt: { $lt: limite },
      _id: { $nin: await Pedido.distinct("clienteId") },
    }),
    aplicar: (ids) => anonimizarUsuarios(ids),
  },
  solicitacoes_encerradas: {
    descricao: "Solicitações de titulares encerradas",
    dados: "Nome e e-mail do solicitante, descrição, resposta e anotações",
    acao: "anonimizar",
    fundamento: "Prestação de contas do atendimento (art. 37 e 18 da LGPD); protocolo, categoria e datas são mantidos",
    referenciaData: "data de encerramento",
    colecao: SolicitacaoTitular,
    filtro: async (limite) => ({ encerradaEm: { $lt: limite }, anonimizadaEm: { $exists: false } }),
    aplicar: async (ids) => {
      let total = 0;
      for (const id of ids) {
        const resultado = await SolicitacaoTitular.updateOne(
          { _id: id },
          {
            $set: {
              "solicitante.nome": "Titular anonimizado",
              "solicitante.email": `anonimizado.${sufixo()}@anonimizado.invalid`,
              descricao: "[removido pela política de retenção]",
              resposta: "[removida pela política de retenção]",
              "historico.$[].nota": null,
              anonimizadaEm: new Date(),
            },
          },
          { strict: false }
        );
        total += resultado.modifiedCount;
      }
      return total;
    },
  },
  consentimentos_contas_encerradas: {
    descricao: "Histórico de consentimentos opcionais de contas encerradas",
    dados: "Escolhas sobre conteúdo de terceiros (YouTube)",
    acao: "eliminar",
    fundamento: "Prova do consentimento até o fim do prazo prescricional aplicável",
    referenciaData: "data do encerramento da conta",
    colecao: Consentimento,
    filtro: async (limite) => ({ usuarioId: { $in: await Usuario.distinct("_id", { encerradaEm: { $lt: limite } }) } }),
    aplicar: async (ids) => (await Consentimento.deleteMany({ _id: { $in: ids } })).deletedCount,
  },
  contatos_em_pedidos_de_contas_encerradas: {
    descricao: "E-mail, telefone e WhatsApp copiados nos pedidos de contas encerradas",
    dados: "emailCliente, telefoneCliente, whatsappCliente (razão social e CNPJ são mantidos)",
    acao: "anonimizar",
    fundamento: "Pedidos são conservados por obrigação fiscal; os contatos pessoais deixam de ser necessários",
    referenciaData: "data do pedido (somente pedidos finalizados)",
    colecao: Pedido,
    filtro: async (limite) => ({
      clienteId: { $in: await Usuario.distinct("_id", { encerradaEm: { $ne: null } }) },
      status: { $in: STATUS_PEDIDO_FINAL },
      createdAt: { $lt: limite },
      contatosAnonimizadosEm: { $exists: false },
    }),
    aplicar: async (ids) => (await Pedido.updateMany(
      { _id: { $in: ids } },
      { $unset: { emailCliente: 1, telefoneCliente: 1, whatsappCliente: 1 }, $set: { contatosAnonimizadosEm: new Date() } },
      { strict: false }
    )).modifiedCount,
  },
  natal_2026_participantes: {
    descricao: "Dados pessoais dos responsáveis por pet shops no Natal Premiado 2026",
    dados: "Responsável, WhatsApp, Instagram, CPF (quando pessoa física), dados técnicos de origem",
    acao: "anonimizar",
    fundamento: "Regulamento e prestação de contas da campanha; CNPJ, cupons e valores são mantidos para auditoria",
    referenciaData: `data do sorteio (${NATAL_2026.sorteio.toISOString().slice(0, 10)})`,
    observacao: "Os comprovantes no Cloudinary não são apagados por esta rotina (procedimento manual pendente).",
    colecao: NatalParticipacao,
    // O prazo conta a partir do sorteio: nada é elegível antes dele.
    filtro: async (limite) => (NATAL_2026.sorteio.getTime() < limite.getTime()
      ? { campanha: "natal-2026", anonimizadaEm: { $exists: false } }
      : { _id: { $exists: false } }),
    aplicar: async (ids) => (await NatalParticipacao.collection.updateMany(
      { _id: { $in: ids } },
      [{
        $set: {
          "petshop.responsavel": "Anonimizado",
          "petshop.whatsapp": "00000000000",
          "petshop.instagram": "anonimizado",
          "petshop.documento": { $cond: [{ $eq: [{ $strLenCP: { $ifNull: ["$petshop.documento", ""] } }, 11] }, "00000000000", "$petshop.documento"] },
          anonimizadaEm: "$$NOW",
        },
      }, { $unset: ["origem.ipHash", "origem.userAgent"] }]
    )).modifiedCount,
  },
});

const anonimizarUsuarios = async (ids) => {
  let total = 0;
  for (const id of ids) {
    const usuario = await Usuario.findById(id).select("cnpj").lean();
    const cpf = /^\d{11}$/.test(String(usuario?.cnpj || ""));
    const resultado = await Usuario.updateOne(
      { _id: id, encerradaEm: null },
      {
        $set: {
          nomeResponsavel: `Titular removido ${sufixo()}`,
          email: `removido.${sufixo()}@anonimizado.invalid`,
          senha: await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 4),
          ativo: false,
          statusCadastro: "inativo",
          encerradaEm: new Date(),
          anonimizadoEm: new Date(),
          emailVerificadoEm: null,
        },
        $unset: {
          telefone: 1, whatsapp: 1, instagram: 1, tiktok: 1, observacaoCadastro: 1, nomeProfissional: 1, cidade: 1,
          alteracaoEmail: 1, aceitesVigentes: 1, historicoAdministrativo: 1, ...(cpf ? { cnpj: 1 } : {}),
        },
        $inc: { tokenVersion: 1 },
      },
      { strict: false }
    );
    total += resultado.modifiedCount;
  }
  return total;
};

// ---------------------------------------------------------------------------
export const lerConfiguracao = async () => {
  const doc = await ConfiguracaoRetencao.findById("retencao").lean();
  return doc?.categorias || {};
};

export const atualizarCategoria = async ({ categoria, prazoDias, validadoJuridicamente, observacao, autorId }) => {
  if (!Object.hasOwn(CATEGORIAS, categoria)) throw Object.assign(new Error("Categoria desconhecida."), { status: 400 });
  if (prazoDias !== null && (!Number.isInteger(prazoDias) || prazoDias < 1 || prazoDias > 36500)) {
    throw Object.assign(new Error("Informe o prazo em dias (1 a 36500) ou deixe em branco."), { status: 400 });
  }
  const valor = {
    prazoDias,
    validadoJuridicamente: prazoDias !== null && validadoJuridicamente === true,
    observacao: typeof observacao === "string" ? observacao.trim().slice(0, 500) : "",
    alteradoEm: new Date(),
    alteradoPor: autorId,
  };
  await ConfiguracaoRetencao.updateOne(
    { _id: "retencao" },
    { $set: { [`categorias.${categoria}`]: valor, alteradoPor: autorId, alteradoEm: new Date() } },
    { upsert: true }
  );
  return valor;
};

const idsBloqueados = (categoria) => BloqueioRetencao.distinct("documentoId", { categoria, removidoEm: null });

const selecionar = async (categoria, config, limiteRegistros) => {
  const definicao = CATEGORIAS[categoria];
  const limite = new Date(Date.now() - config.prazoDias * DIA_MS);
  const filtro = await definicao.filtro(limite);
  const bloqueados = await idsBloqueados(categoria);
  if (bloqueados.length) filtro._id = { ...(filtro._id || {}), $nin: [...(filtro._id?.$nin || []), ...bloqueados] };
  const [total, amostra] = await Promise.all([
    definicao.colecao.countDocuments(filtro),
    definicao.colecao.find(filtro).sort({ _id: 1 }).limit(limiteRegistros).select("_id").lean(),
  ]);
  return { total, ids: amostra.map((doc) => doc._id), limite, bloqueados: bloqueados.length };
};

// Relatório (sempre sem dados pessoais): situação e quantidade elegível por categoria.
export const relatorioRetencao = async () => {
  const config = await lerConfiguracao();
  const categorias = [];
  for (const [id, definicao] of Object.entries(CATEGORIAS)) {
    const atual = config[id] || {};
    let elegiveis = null;
    let bloqueados = (await idsBloqueados(id)).length;
    if (Number.isInteger(atual.prazoDias)) {
      const selecao = await selecionar(id, atual, 1);
      elegiveis = selecao.total;
      bloqueados = selecao.bloqueados;
    }
    categorias.push({
      id,
      descricao: definicao.descricao,
      dados: definicao.dados,
      acao: definicao.acao,
      fundamento: definicao.fundamento,
      referenciaData: definicao.referenciaData,
      observacao: definicao.observacao || null,
      prazoDias: Number.isInteger(atual.prazoDias) ? atual.prazoDias : null,
      validadoJuridicamente: Boolean(atual.validadoJuridicamente),
      observacaoEmpresa: atual.observacao || "",
      elegiveis,
      bloqueados,
    });
  }
  return { execucaoHabilitada: execucaoHabilitada(), categorias, automaticas: CATEGORIAS_AUTOMATICAS };
};

/**
 * Simula (padrão) ou executa o descarte de uma categoria, em lotes.
 * Retorna apenas contagens.
 */
export const executarRetencao = async ({ categoria, dryRun = true, limite = 200, atorId = null, req = null }) => {
  if (!Object.hasOwn(CATEGORIAS, categoria)) throw Object.assign(new Error("Categoria desconhecida."), { status: 400 });
  if (mongoose.connection.readyState !== 1) throw Object.assign(new Error("Banco indisponível."), { status: 503 });
  const config = (await lerConfiguracao())[categoria] || {};
  if (!Number.isInteger(config.prazoDias)) {
    throw Object.assign(new Error("Prazo ainda não definido para esta categoria. Nenhum registro é elegível."), { status: 409, code: "PRAZO_NAO_DEFINIDO" });
  }
  const lote = Math.min(Math.max(Number(limite) || 200, 1), 1000);
  const selecao = await selecionar(categoria, config, lote);
  if (dryRun) {
    await registrarEvento({ tipo: "retencao_simulada", categoria: "admin", atorId, req, detalhes: { categoriaRetencao: categoria, elegiveis: selecao.total, prazoDias: config.prazoDias } });
    return { dryRun: true, categoria, elegiveis: selecao.total, loteAtual: selecao.ids.length, bloqueados: selecao.bloqueados, limiteData: selecao.limite };
  }
  if (!execucaoHabilitada()) {
    throw Object.assign(new Error("Execução real desabilitada neste ambiente (RETENCAO_EXECUCAO_HABILITADA)."), { status: 409, code: "EXECUCAO_DESABILITADA" });
  }
  if (!config.validadoJuridicamente) {
    throw Object.assign(new Error("O prazo desta categoria ainda não foi marcado como validado juridicamente."), { status: 409, code: "SEM_VALIDACAO_JURIDICA" });
  }
  const processados = await CATEGORIAS[categoria].aplicar(selecao.ids);
  await registrarEvento({ tipo: "retencao_executada", categoria: "admin", atorId, req, detalhes: { categoriaRetencao: categoria, processados, restantes: Math.max(selecao.total - processados, 0), acao: CATEGORIAS[categoria].acao } });
  return { dryRun: false, categoria, processados, restantes: Math.max(selecao.total - processados, 0) };
};

export const bloquearRegistro = async ({ categoria, documentoId, motivo, autorId, req }) => {
  if (!Object.hasOwn(CATEGORIAS, categoria)) throw Object.assign(new Error("Categoria desconhecida."), { status: 400 });
  if (!mongoose.isValidObjectId(documentoId)) throw Object.assign(new Error("Identificador inválido."), { status: 400 });
  const texto = typeof motivo === "string" ? motivo.trim() : "";
  if (texto.length < 10) throw Object.assign(new Error("Descreva o motivo do bloqueio (mínimo 10 caracteres)."), { status: 400 });
  const bloqueio = await BloqueioRetencao.create({ categoria, documentoId, motivo: texto, criadoPor: autorId });
  await registrarEvento({ tipo: "retencao_bloqueio", categoria: "admin", atorId: autorId, req, detalhes: { categoriaRetencao: categoria, documentoId: String(documentoId), acao: "criado" } });
  return bloqueio;
};
