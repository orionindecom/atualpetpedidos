import { hasPermission, isSalesUser } from "../utils/permissions.js";
import { filtroPedidos, podeAcessarPedido } from "../services/authorizationService.js";
import Pedido from "../models/Pedido.js";
import PrecoProduto from "../models/PrecoProduto.js";
import Produto from "../models/Produto.js";
import { ClientePedidoError, obterClientePedido } from "../services/clientePedidoService.js";
import { gerarNumeroPedido } from "../utils/gerarNumeroPedido.js";
import { gerarPdfPedido } from "../services/pdfService.js";
import { gerarPdfRelatorioPedido } from "../services/pdfAuditoriaPedidoService.js";
import {
  buildClientReceiptConfirmationUpdate,
  buildStatusHistoryEntry,
  enrichInternalOrderDetail,
  enrichOrderSeparation,
  initializeOrderItemSeparation,
  PEDIDO_STATUS,
  pedidoPossuiEntregaConfirmada,
  sanitizeClientOrder,
  validarTransicaoPedido,
} from "../utils/pedidoLogistica.js";
import {
  applyAdminOrderEdit,
  pedidoPodeSerEditadoPeloAdmin,
} from "../utils/pedidoEdicaoAdmin.js";
import mongoose from "mongoose";
import { natalBancoDisponivel, NatalError } from "../services/natalBaseService.js";
import { recalcularConta } from "../services/natalContaService.js";
import { sincronizarPedidoNatalSeguro } from "../services/natalLoteService.js";
import {
  aplicarRevisaoBeneficios,
  avaliarReducaoPedido,
  validarDecisaoRevisao,
} from "../services/natalRevisaoService.js";
import {
  isOptionalString,
  isValidObjectId,
  sendServerError,
} from "../utils/validation.js";

const statusPermitidos = new Set(PEDIDO_STATUS);

const validarItens = (itens) => (
  Array.isArray(itens) &&
  itens.length > 0 &&
  itens.length <= 200
);

// Pedidos trabalham com unidades inteiras; frações geravam itens impossíveis de separar.
const quantidadeValida = (value) => {
  const quantidade = Number(value);
  return Number.isInteger(quantidade) && quantidade >= 1 && quantidade <= 999999;
};

// Valores monetários são gravados em centavos exatos para evitar resíduos de ponto flutuante.
const arredondarMoeda = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const MAX_TENTATIVAS_NUMERO_PEDIDO = 5;

const criarPedidoComNumeroUnico = async (dadosPedido) => {
  for (
    let tentativa = 1;
    tentativa <= MAX_TENTATIVAS_NUMERO_PEDIDO;
    tentativa += 1
  ) {
    try {
      return await Pedido.create({
        ...dadosPedido,
        // Após uma colisão, o contador é realinhado com os números já gravados.
        numeroPedido: await gerarNumeroPedido({ sincronizar: tentativa > 1 }),
      });
    } catch (error) {
      const colisaoNumeroPedido =
        error?.code === 11000 &&
        (error?.keyPattern?.numeroPedido || error?.keyValue?.numeroPedido);

      if (!colisaoNumeroPedido || tentativa === MAX_TENTATIVAS_NUMERO_PEDIDO) {
        throw error;
      }
    }
  }

  throw new Error("Não foi possível gerar um número de pedido único");
};

const montarItensPedido = async (itens, tabelaPrecoId) => {
  const itensPedido = [];
  let valorTotal = 0;

  const itensValidos = itens
    .map((item) => ({
      produtoId: item?.produtoId,
      quantidade: Number(item?.quantidade),
    }))
    .filter(
      (item) =>
        isValidObjectId(item.produtoId) &&
        quantidadeValida(item.quantidade)
    );

  if (itensValidos.length === 0) {
    return { itensPedido, valorTotal };
  }

  const produtoIds = [...new Set(itensValidos.map((item) => item.produtoId))];
  const [produtos, precos] = await Promise.all([
    Produto.find({
      _id: { $in: produtoIds },
      ativo: true,
    })
      .select("_id nome")
      .lean()
      .maxTimeMS(5000),
    PrecoProduto.find({
      produtoId: { $in: produtoIds },
      tabelaPrecoId,
    })
      .select("produtoId valor")
      .lean()
      .maxTimeMS(5000),
  ]);

  const produtosPorId = new Map(
    produtos.map((produto) => [String(produto._id), produto])
  );
  const precosPorProduto = new Map(
    precos.map((preco) => [String(preco.produtoId), preco.valor])
  );

  for (const item of itensValidos) {
    const produto = produtosPorId.get(String(item.produtoId));
    const valorUnitario = precosPorProduto.get(String(item.produtoId));

    if (!produto || valorUnitario === undefined) {
      continue;
    }

    const subtotal = arredondarMoeda(valorUnitario * item.quantidade);

    valorTotal = arredondarMoeda(valorTotal + subtotal);

    itensPedido.push(initializeOrderItemSeparation({
      produtoId: produto._id,
      nomeProduto: produto.nome,
      quantidade: item.quantidade,
      valorUnitario,
      subtotal,
    }));
  }

  return {
    itensPedido,
    valorTotal,
  };
};

export const criarPedido = async (req, res) => {
  try {
    const { itens, observacao } = req.body;
    const comercial = isSalesUser(req.usuario);

    if (!(req.usuario.tipo === "cliente" || hasPermission(req.usuario, "criarPedidos"))) {
      return res.status(403).json({ message: "Acesso negado" });
    }

    if (!validarItens(itens) || !isOptionalString(observacao, 1000) ||
      itens.some((item) => !isValidObjectId(item?.produtoId) || !quantidadeValida(item?.quantidade)) ||
      new Set(itens.map((item) => String(item.produtoId))).size !== itens.length) {
      return res.status(400).json({
        message: "Dados do pedido inválidos",
      });
    }

    const { cliente, tabela } = await obterClientePedido(
      comercial ? req.body.clienteId : req.usuario._id, req.usuario
    );
    if (comercial && req.body.tabelaPrecoId && String(req.body.tabelaPrecoId) !== String(cliente.tabelaPrecoId)) {
      return res.status(409).json({ message: "A tabela do distribuidor mudou. Selecione-o novamente para revisar os preços." });
    }

    const { itensPedido, valorTotal } = await montarItensPedido(
      itens,
      cliente.tabelaPrecoId
    );

    if (itensPedido.length !== itens.length) {
      return res.status(400).json({
        message:
          "Há produtos indisponíveis ou sem preço na tabela do cliente. Atualize o catálogo e revise o pedido.",
      });
    }

    const agora = new Date();

    const pedido = await criarPedidoComNumeroUnico({
      clienteId: cliente._id,
      vendedorResponsavelId: cliente.vendedorResponsavelId,
      origem: comercial ? "comercial" : "cliente",
      criadoPor: {
        usuarioId: req.usuario._id,
        usuarioNome: req.usuario.nomeResponsavel || req.usuario.nomeFantasia || "Usuário",
        usuarioTipo: req.usuario.tipo,
      },
      nomeResponsavel: cliente.nomeResponsavel,
      nomeFantasiaCliente: cliente.nomeFantasia,
      razaoSocialCliente: cliente.razaoSocial,
      cnpjCliente: cliente.cnpj,
      emailCliente: cliente.email,
      telefoneCliente: cliente.telefone,
      whatsappCliente: cliente.whatsapp,

      tabelaPrecoId: cliente.tabelaPrecoId,
      nomeTabela: tabela.nome,

      dia: agora.getDate(),
      mes: agora.getMonth() + 1,
      ano: agora.getFullYear(),

      itens: itensPedido,
      valorTotal,
      status: "aguardando_aprovacao",
      conferenciaObrigatoria: true,
      fechamentoLogisticoObrigatorio: true,
      observacao: observacao?.trim(),
    });

    return res.status(201).json({
      message: "Pedido criado com sucesso",
      pedido: sanitizeClientOrder(pedido),
    });
  } catch (error) {
    if (error instanceof ClientePedidoError) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error("[pedidos] Falha em criar pedido", {
      name: error?.name,
      code: error?.code,
      keyPattern: error?.keyPattern ? Object.keys(error.keyPattern) : undefined,
      validationPaths: error?.errors ? Object.keys(error.errors) : undefined,
      usuarioTipo: req.usuario?.tipo,
      origem: isSalesUser(req.usuario) ? "comercial" : "cliente",
      quantidadeItens: Array.isArray(req.body?.itens) ? req.body.itens.length : undefined,
    });
    return sendServerError(res);
  }
};

export const listarMeusPedidos = async (req, res) => {
  try {
    const pedidos = await Pedido.find({
      clienteId: req.usuario._id,
    })
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json(pedidos.map(sanitizeClientOrder));
  } catch (error) {
    return sendServerError(res);
  }
};

export const confirmarRecebimento = async (req, res) => {
  try {
    const update = buildClientReceiptConfirmationUpdate({
      usuario: req.usuario,
    });
    update.$inc = { __v: 1 };
    const pedido = await Pedido.findOneAndUpdate(
      {
        _id: req.params.id,
        clienteId: req.usuario._id,
        status: "enviado",
      },
      update,
      {
        returnDocument: 'after',
        runValidators: true,
      }
    );

    if (pedido) {
      return res.status(200).json({
        message: "Recebimento confirmado com sucesso",
        pedido: sanitizeClientOrder(pedido),
      });
    }

    const pedidoExistente = await Pedido.findById(req.params.id)
      .select("clienteId status")
      .lean();

    if (!pedidoExistente) {
      return res.status(404).json({ message: "Pedido não encontrado" });
    }

    if (String(pedidoExistente.clienteId) !== String(req.usuario._id)) {
      return res.status(403).json({
        message: "Você não tem permissão para confirmar este pedido",
      });
    }

    if (pedidoExistente.status === "entregue") {
      return res.status(409).json({ message: "Recebimento já confirmado" });
    }

    return res.status(409).json({
      message: "O recebimento só pode ser confirmado após o envio do pedido",
    });
  } catch (error) {
    return sendServerError(res);
  }
};

export const listarTodosPedidos = async (req, res) => {
  try {
    const pedidos = await Pedido.find(await filtroPedidos(req.usuario)).sort({ createdAt: -1 }).lean();

    return res.status(200).json(pedidos.map(enrichOrderSeparation));
  } catch (error) {
    return sendServerError(res);
  }
};

export const buscarPedidoPorId = async (req, res) => {
  try {
    const gestorComercial = hasPermission(req.usuario, "pedidosTodos");
    const query = Pedido.findById(req.params.id);
    if (gestorComercial) {
      query.select("+historicoStatus +observacaoLogistica +ocorrencias +historicoAlteracoes +historicoConferencias +historicoCienciasLogistica");
    }
    const pedido = await query;

    if (!pedido) {
      return res.status(404).json({
        message: "Pedido não encontrado",
      });
    }

    if (
      !(await podeAcessarPedido(req.usuario, pedido))
    ) {
      return res.status(403).json({
        message: "Você não tem permissão para acessar este pedido",
      });
    }

    return res.status(200).json(
      (gestorComercial || hasPermission(req.usuario, "pedidosCarteira"))
        ? enrichInternalOrderDetail(pedido)
        : sanitizeClientOrder(pedido)
    );
  } catch (error) {
    return sendServerError(res);
  }
};

export const gerarPdf = async (req, res) => {
  try {
    const pedido = await Pedido.findById(req.params.id);

    if (!pedido) {
      return res.status(404).json({
        message: "Pedido não encontrado",
      });
    }

    if (
      !(await podeAcessarPedido(req.usuario, pedido))
    ) {
      return res.status(403).json({
        message: "Sem permissão",
      });
    }

    return gerarPdfPedido(pedido, res);
  } catch (error) {
    return sendServerError(res);
  }
};

export const gerarRelatorioPedidoAdmin = async (req, res) => {
  try {
    const pedido = await Pedido.findById(req.params.id)
      .select("+historicoStatus +observacaoLogistica +ocorrencias +historicoAlteracoes +historicoConferencias +historicoCienciasLogistica")
      .lean()
      .maxTimeMS(5000);

    if (!pedido) {
      return res.status(404).json({ message: "Pedido não encontrado" });
    }

    return gerarPdfRelatorioPedido(pedido, res);
  } catch {
    return sendServerError(res);
  }
};

export const atualizarStatusPedido = async (req, res) => {
  try {
    const { status } = req.body;

    if (!statusPermitidos.has(status)) {
      return res.status(400).json({
        message: "Status inválido",
      });
    }

    if (status === "retirado") {
      return res.status(409).json({ message: "Use a ação administrativa de retirada do pedido" });
    }

    if (status === "entregue") {
      return res.status(409).json({
        message: "O status Entregue deve ser confirmado pelo cliente",
      });
    }

    if (["aguardando_aprovacao", "aprovado"].includes(status)) {
      return res.status(409).json({
        message: "Use a ação específica de aprovação para liberar o pedido",
      });
    }

    const pedido = await Pedido.findById(req.params.id).select("+historicoStatus");

    if (!pedido) {
      return res.status(404).json({
        message: "Pedido não encontrado",
      });
    }

    const validacaoTransicao = validarTransicaoPedido({
      pedido,
      novoStatus: status,
      usuarioTipo: "admin",
    });
    if (!validacaoTransicao.valid) {
      return res.status(409).json({
        message: validacaoTransicao.message,
      });
    }

    if (pedido.status !== status) {
      const statusAnterior = pedido.status;
      pedido.status = status;
      pedido.historicoStatus ||= [];
      pedido.historicoStatus.push(buildStatusHistoryEntry({
        statusAnterior,
        novoStatus: status,
        usuario: req.usuario,
      }));
    }

    await pedido.save();
    if (pedido.status === "cancelado") {
      await sincronizarPedidoNatalSeguro({ pedido, usuario: req.usuario, origem: "cancelamento" });
    }

    return res.status(200).json({
      message: "Status atualizado",
      pedido,
    });
  } catch (error) {
    return sendServerError(res);
  }
};

export const aprovarPedidoAdmin = async (req, res) => {
  try {
    if (!hasPermission(req.usuario, "pedidosTodos")) {
      const alvo = await Pedido.findById(req.params.id);
      if (!alvo || !(await podeAcessarPedido(req.usuario, alvo))) return res.status(403).json({ message: "Acesso negado" });
    }
    const now = new Date();
    const aprovacao = {
      aprovadoEm: now,
      usuarioId: req.usuario._id,
      usuarioNome:
        req.usuario.nomeResponsavel || req.usuario.nomeFantasia || "Administrador",
      usuarioTipo: req.usuario.tipo,
    };
    const pedido = await Pedido.findOneAndUpdate(
      {
        _id: req.params.id,
        status: "aguardando_aprovacao",
      },
      {
        $set: {
          status: "aprovado",
          aprovacao,
        },
        $push: {
          historicoStatus: buildStatusHistoryEntry({
            statusAnterior: "aguardando_aprovacao",
            novoStatus: "aprovado",
            usuario: req.usuario,
            observacao: "Pedido aprovado e liberado para a Logística",
            now,
          }),
        },
        $inc: { __v: 1 },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).select("+historicoStatus +observacaoLogistica +ocorrencias");

    if (pedido) {
      // Cupons do Natal Premiado são liberados na aprovação, sem aguardar faturamento.
      await sincronizarPedidoNatalSeguro({ pedido, usuario: req.usuario, origem: "aprovacao" });
      return res.status(200).json({
        message: "Pedido aprovado e liberado para a Logística",
        pedido: enrichInternalOrderDetail(pedido),
      });
    }

    const pedidoExistente = await Pedido.findById(req.params.id)
      .select("status aprovacao")
      .lean();
    if (!pedidoExistente) {
      return res.status(404).json({ message: "Pedido não encontrado" });
    }

    return res.status(409).json({
      message: pedidoExistente.status === "aprovado"
        ? "Este pedido já foi aprovado"
        : "Somente pedidos aguardando aprovação podem ser aprovados",
    });
  } catch (error) {
    return sendServerError(res);
  }
};

export const atualizarPedidoAdmin = async (req, res) => {
  try {
    const { itens, observacao, versaoPedido } = req.body;

    if (
      !validarItens(itens) ||
      // Itens inválidos ou repetidos eram descartados em silêncio na edição.
      itens.some((item) => !isValidObjectId(item?.produtoId) || !quantidadeValida(item?.quantidade)) ||
      new Set(itens.map((item) => String(item.produtoId))).size !== itens.length ||
      !isOptionalString(observacao, 1000) ||
      !Number.isInteger(Number(versaoPedido)) ||
      Number(versaoPedido) < 0
    ) {
      return res.status(400).json({
        message: "Dados do pedido inválidos",
      });
    }

    let pedido = await Pedido.findById(req.params.id)
      .select("+historicoStatus +ocorrencias +historicoAlteracoes +historicoConferencias +historicoCienciasLogistica");

    if (!pedido) {
      return res.status(404).json({
        message: "Pedido não encontrado",
      });
    }

    if (!hasPermission(req.usuario, "editarPedidos") || !(await podeAcessarPedido(req.usuario, pedido))) {
      return res.status(403).json({ message: "Sem permissão para editar este pedido" });
    }
    if (!hasPermission(req.usuario, "pedidosTodos") && !["aguardando_aprovacao", "novo", "em_analise"].includes(pedido.status)) {
      return res.status(409).json({ message: "Este pedido já entrou na operação e não pode ser editado pelo vendedor" });
    }

    if (Number(pedido.__v || 0) !== Number(versaoPedido)) {
      return res.status(409).json({
        message: "Este pedido foi atualizado por outra pessoa. Reabra a edição para usar os dados atuais",
        versaoAtual: Number(pedido.__v || 0),
      });
    }

    if (!pedidoPodeSerEditadoPeloAdmin(pedido)) {
      return res.status(409).json({
        message: pedido.status === "faturado"
          ? "Pedidos faturados não podem mais ter itens ou quantidades alterados"
          : "Os itens deste pedido não podem mais ser alterados nesta etapa",
      });
    }

    const { itensPedido, valorTotal } = await montarItensPedido(
      itens,
      pedido.tabelaPrecoId
    );

    if (itensPedido.length === 0) {
      return res.status(400).json({
        message: "Nenhum item válido encontrado",
      });
    }

    // Antes, itens sem preço ou inativos sumiam do pedido sem aviso ao salvar.
    if (itensPedido.length !== itens.length) {
      const encontrados = new Set(itensPedido.map((item) => String(item.produtoId)));
      const ausentes = (pedido.itens || [])
        .filter((item) => !encontrados.has(String(item.produtoId)) && itens.some((entrada) => String(entrada.produtoId) === String(item.produtoId)))
        .map((item) => item.nomeProduto);
      return res.status(400).json({
        message: `Há produtos inativos ou sem preço na tabela do cliente${ausentes.length ? `: ${ausentes.slice(0, 3).join(", ")}` : ""}. Remova-os ou ajuste a tabela antes de salvar.`,
      });
    }

    // Natal Premiado 2026: redução que atinge benefícios já concedidos exige a decisão
    // administrativa de manter ou adequar, sempre gravada junto com a edição.
    const valorAnterior = Number(pedido.valorTotal || 0);
    const avaliacaoNatal = natalBancoDisponivel()
      ? await avaliarReducaoPedido({ pedido, valorNovo: valorTotal })
      : { exige: false };
    const exigeRevisao = avaliacaoNatal.exige;
    let decisaoNatal = null;
    if (exigeRevisao) {
      if (!req.body.revisaoBeneficios) {
        return res.status(409).json({
          codigo: "revisao_beneficios_obrigatoria",
          message: "A redução deste pedido atinge benefícios já concedidos no Natal Premiado. Decida se eles serão mantidos ou adequados ao novo valor.",
          revisao: avaliacaoNatal.previa,
        });
      }
      try {
        decisaoNatal = validarDecisaoRevisao(req.body.revisaoBeneficios, req.usuario);
      } catch (error) {
        if (error instanceof NatalError) return res.status(error.statusCode).json({ message: error.message, codigo: error.code });
        throw error;
      }
    }

    let result;
    let revisaoNatal = null;
    if (exigeRevisao) {
      // Edição e revisão formam uma única operação: ou ambas são gravadas, ou nenhuma.
      // Conflitos transitórios (ex.: aprovação simultânea no mesmo saldo) repetem a
      // operação a partir do estado gravado, que não mudou porque nada foi confirmado.
      const MAX_TENTATIVAS_REVISAO = 8;
      let pedidoAlvo = pedido;
      for (let tentativa = 1; tentativa <= MAX_TENTATIVAS_REVISAO; tentativa += 1) {
        if (tentativa > 1) {
          pedidoAlvo = await Pedido.findById(req.params.id)
            .select("+historicoStatus +ocorrencias +historicoAlteracoes +historicoConferencias +historicoCienciasLogistica");
          if (!pedidoAlvo || Number(pedidoAlvo.__v || 0) !== Number(versaoPedido)) {
            return res.status(409).json({
              message: "Este pedido foi atualizado por outra pessoa durante a revisão. Nada foi salvo; reabra a edição e tente novamente.",
            });
          }
        }
        result = applyAdminOrderEdit({
          pedido: pedidoAlvo,
          itensPedido,
          valorTotal,
          observacao: observacao?.trim() ?? pedidoAlvo.observacao,
          usuario: req.usuario,
        });
        const session = await mongoose.startSession();
        try {
          session.startTransaction();
          await pedidoAlvo.save({ session });
          revisaoNatal = await aplicarRevisaoBeneficios({
            clienteId: pedidoAlvo.clienteId,
            pedidoRef: { pedidoId: pedidoAlvo._id, numeroPedido: pedidoAlvo.numeroPedido },
            valorAnterior,
            valorNovo: valorTotal,
            ...decisaoNatal,
            usuario: req.usuario,
            session,
          });
          await session.commitTransaction();
          pedido = pedidoAlvo;
          break;
        } catch (error) {
          await session.abortTransaction().catch(() => {});
          const transitorio = error?.code === 112 || error?.hasErrorLabel?.("TransientTransactionError");
          if (transitorio && tentativa < MAX_TENTATIVAS_REVISAO) {
            await new Promise((resolve) => { setTimeout(resolve, 15 + Math.floor(Math.random() * 40) * tentativa); });
            continue;
          }
          if (error instanceof NatalError) return res.status(error.statusCode).json({ message: error.message, codigo: error.code });
          if (error?.name === "VersionError" || transitorio) {
            return res.status(409).json({
              message: "Este pedido foi atualizado por outra pessoa durante a revisão. Nada foi salvo; reabra a edição e tente novamente.",
            });
          }
          throw error;
        } finally {
          await session.endSession();
        }
      }
    } else {
      result = applyAdminOrderEdit({
        pedido,
        itensPedido,
        valorTotal,
        observacao: observacao?.trim() ?? pedido.observacao,
        usuario: req.usuario,
      });
      await pedido.save();
      await sincronizarPedidoNatalSeguro({ pedido, usuario: req.usuario, origem: "edicao" });
    }

    return res.status(200).json({
      ...(revisaoNatal ? {
        revisaoBeneficios: {
          decisao: revisaoNatal.revisao.decisao,
          cupons: revisaoNatal.revisao.faixaResultante.cupons,
          participacoesInvalidadas: revisaoNatal.invalidadas,
        },
      } : {}),
      message: result.separationReopened
        ? "Pedido atualizado. A separação foi reaberta para adequação às quantidades atuais"
        : result.physicalOrderChanged
          ? "Pedido atualizado. A conferência deverá validar a versão atual"
          : "Pedido atualizado com sucesso",
      pedido: enrichInternalOrderDetail(pedido),
    });
  } catch (error) {
    if (error?.name === "VersionError") {
      return res.status(409).json({
        message: "Este pedido foi atualizado por outra pessoa. Reabra a edição antes de salvar novamente",
      });
    }
    return sendServerError(res);
  }
};

export const excluirPedidoAdmin = async (req, res) => {
  try {
    const pedido = await Pedido.findById(req.params.id).select("+historicoStatus");

    if (!pedido) {
      return res.status(404).json({
        message: "Pedido não encontrado",
      });
    }

    if (!hasPermission(req.usuario, "excluirPedidos") || !(await podeAcessarPedido(req.usuario, pedido))) return res.status(403).json({ message: "Acesso negado" });
    if (pedidoPossuiEntregaConfirmada(pedido)) {
      return res.status(409).json({
        message: "Pedidos entregues são mantidos para consulta e não podem ser excluídos",
      });
    }

    await Pedido.findByIdAndDelete(req.params.id);
    // Lote e participações permanecem. Se a exclusão atingir benefícios concedidos,
    // a conta fica com revisão pendente para decisão administrativa.
    if (natalBancoDisponivel()) {
      await recalcularConta({
        clienteId: pedido.clienteId,
        usuario: req.usuario,
        origem: { tipo: "exclusao", numeroPedido: pedido.numeroPedido },
      }).catch((error) => console.error("[natal-2026] Falha ao recalcular conta após exclusão", { name: error?.name }));
    }

    return res.status(200).json({
      message: "Pedido excluído com sucesso",
    });
  } catch (error) {
    return sendServerError(res);
  }
};
