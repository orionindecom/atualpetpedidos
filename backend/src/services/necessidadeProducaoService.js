import Pedido from "../models/Pedido.js";
import { STATUS_NECESSIDADE_PRODUCAO } from "../utils/necessidadeProducao.js";
import { STATUS_ALERTA_ATIVO } from "../utils/pedidoAlteracaoLogistica.js";

// Mesma regra de calcularNecessidadeProducao, executada no banco:
// pedidos em separação, sem entrega/retirada registrada; falta = pedido - separado
// (separação ausente conta como zero); só entram faltas maiores que zero.
// As duas visões partem destas mesmas linhas, o que impede valores divergentes.

export const VISOES_NECESSIDADE = Object.freeze(["produtos", "pedidos"]);
export const ORDENACOES_NECESSIDADE = Object.freeze({
  produtos: ["falta", "pedidos", "nome"],
  pedidos: ["falta", "produtos", "antigos", "numero"],
});

const LIMITE_PADRAO = 12;
const LIMITE_MAXIMO = 50;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export class NecessidadeQueryError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
  }
}

export const parseNecessidadeQuery = (query = {}) => {
  const visao = query.visao || "produtos";
  if (!VISOES_NECESSIDADE.includes(visao)) throw new NecessidadeQueryError("Visualização inválida");
  const ordenar = query.ordenar || "falta";
  if (!ORDENACOES_NECESSIDADE[visao].includes(ordenar)) throw new NecessidadeQueryError("Ordenação inválida");
  const pagina = query.pagina === undefined || query.pagina === "" ? 1 : Number(query.pagina);
  const limite = query.limite === undefined || query.limite === "" ? LIMITE_PADRAO : Number(query.limite);
  if (!Number.isInteger(pagina) || pagina < 1 || pagina > 100000) throw new NecessidadeQueryError("Página inválida");
  if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_MAXIMO) throw new NecessidadeQueryError("Limite inválido");
  const busca = typeof query.busca === "string" ? query.busca.trim() : "";
  if (busca.length > 100) throw new NecessidadeQueryError("Busca muito longa");
  return { visao, ordenar, pagina, limite, busca };
};

// Linhas de falta: uma por pedido e produto.
export const estagiosLinhasFalta = () => [
  {
    $match: {
      status: { $in: [...STATUS_NECESSIDADE_PRODUCAO] },
      // O registro de conclusão também protege pedidos com status inconsistente.
      $nor: [
        { dataEntrega: { $type: "date" } },
        { retiradoEm: { $type: "date" } },
        { "historicoStatus.novoStatus": { $in: ["entregue", "retirado"] } },
      ],
    },
  },
  { $unwind: "$itens" },
  // A falta é calculada por item, como na regra original: em dados legados com o
  // mesmo produto repetido no pedido, o excedente de uma linha não cobre a outra.
  {
    $set: {
      faltaItem: {
        $max: [{
          $subtract: [
            { $ifNull: ["$itens.quantidade", 0] },
            { $cond: [{ $isNumber: "$itens.quantidadeSeparada" }, "$itens.quantidadeSeparada", 0] },
          ],
        }, 0],
      },
    },
  },
  {
    $group: {
      _id: { pedidoId: "$_id", produtoId: "$itens.produtoId" },
      numeroPedido: { $first: "$numeroPedido" },
      clienteId: { $first: "$clienteId" },
      cliente: {
        $first: {
          $ifNull: ["$nomeFantasiaCliente", "$razaoSocialCliente", "$nomeResponsavel", "Cliente"],
        },
      },
      status: { $first: "$status" },
      criadoEm: { $first: { $ifNull: ["$createdAt", "$dataPedido"] } },
      alteracaoPendente: {
        $first: {
          $and: [
            { $eq: ["$alertaLogistica.pendente", true] },
            { $in: ["$status", [...STATUS_ALERTA_ATIVO]] },
          ],
        },
      },
      nomeProduto: { $first: "$itens.nomeProduto" },
      quantidadeSolicitada: { $sum: { $ifNull: ["$itens.quantidade", 0] } },
      quantidadeSeparada: {
        $sum: { $cond: [{ $isNumber: "$itens.quantidadeSeparada" }, "$itens.quantidadeSeparada", 0] },
      },
      quantidadeFaltante: { $sum: "$faltaItem" },
    },
  },
  { $match: { quantidadeFaltante: { $gt: 0 } } },
];

const agrupamentoPorProduto = [
  { $sort: { quantidadeFaltante: -1, numeroPedido: 1 } },
  {
    $group: {
      _id: "$_id.produtoId",
      nomeProduto: { $first: "$nomeProduto" },
      quantidadeFaltante: { $sum: "$quantidadeFaltante" },
      quantidadePedidos: { $sum: 1 },
      pedidos: {
        $push: {
          pedidoId: "$_id.pedidoId",
          numeroPedido: "$numeroPedido",
          cliente: "$cliente",
          status: "$status",
          alteracaoPendente: "$alteracaoPendente",
          quantidadeSolicitada: "$quantidadeSolicitada",
          quantidadeSeparada: "$quantidadeSeparada",
          quantidadeFaltante: "$quantidadeFaltante",
        },
      },
    },
  },
];

const agrupamentoPorPedido = [
  { $sort: { quantidadeFaltante: -1, nomeProduto: 1 } },
  {
    $group: {
      _id: "$_id.pedidoId",
      numeroPedido: { $first: "$numeroPedido" },
      clienteId: { $first: "$clienteId" },
      cliente: { $first: "$cliente" },
      status: { $first: "$status" },
      criadoEm: { $first: "$criadoEm" },
      alteracaoPendente: { $first: "$alteracaoPendente" },
      quantidadeFaltante: { $sum: "$quantidadeFaltante" },
      quantidadeProdutos: { $sum: 1 },
      itens: {
        $push: {
          produtoId: "$_id.produtoId",
          nomeProduto: "$nomeProduto",
          quantidadeSolicitada: "$quantidadeSolicitada",
          quantidadeSeparada: "$quantidadeSeparada",
          quantidadeFaltante: "$quantidadeFaltante",
        },
      },
    },
  },
];

const ORDEM = {
  produtos: {
    falta: { quantidadeFaltante: -1, nomeProduto: 1, _id: 1 },
    pedidos: { quantidadePedidos: -1, quantidadeFaltante: -1, nomeProduto: 1, _id: 1 },
    nome: { nomeProduto: 1, _id: 1 },
  },
  pedidos: {
    falta: { quantidadeFaltante: -1, numeroPedido: 1, _id: 1 },
    produtos: { quantidadeProdutos: -1, quantidadeFaltante: -1, numeroPedido: 1, _id: 1 },
    antigos: { criadoEm: 1, numeroPedido: 1, _id: 1 },
    numero: { numeroPedido: 1, _id: 1 },
  },
};

const filtroBusca = (visao, busca) => {
  if (!busca) return [];
  const regex = new RegExp(escapeRegex(busca), "i");
  return [{
    $match: visao === "produtos"
      ? { $or: [{ nomeProduto: regex }, { "pedidos.numeroPedido": regex }] }
      : { $or: [{ numeroPedido: regex }, { cliente: regex }, { "itens.nomeProduto": regex }] },
  }];
};

export const consultarNecessidadeProducao = async (query) => {
  const { visao, ordenar, pagina, limite, busca } = parseNecessidadeQuery(query);
  const agrupamento = visao === "produtos" ? agrupamentoPorProduto : agrupamentoPorPedido;
  const registros = [...agrupamento, ...filtroBusca(visao, busca)];

  const [resultado] = await Pedido.aggregate([
    ...estagiosLinhasFalta(),
    {
      $facet: {
        resumo: [{
          $group: {
            _id: null,
            quantidadeFaltante: { $sum: "$quantidadeFaltante" },
            pedidos: { $addToSet: "$_id.pedidoId" },
            produtos: { $addToSet: "$_id.produtoId" },
          },
        }, {
          $project: {
            _id: 0,
            quantidadeFaltante: 1,
            quantidadePedidos: { $size: "$pedidos" },
            quantidadeProdutos: { $size: "$produtos" },
          },
        }],
        total: [...registros, { $count: "total" }],
        pagina: [
          ...registros,
          { $sort: ORDEM[visao][ordenar] },
          { $skip: (pagina - 1) * limite },
          { $limit: limite },
          ...(visao === "produtos"
            ? [
              { $lookup: { from: "produtos", localField: "_id", foreignField: "_id", as: "produto", pipeline: [{ $project: { linha: 1, categoria: 1 } }] } },
              { $set: { linha: { $first: "$produto.linha" }, categoria: { $first: "$produto.categoria" } } },
              { $unset: "produto" },
            ]
            : []),
        ],
      },
    },
  ]).option({ maxTimeMS: 8000 });

  const totalItens = resultado?.total?.[0]?.total || 0;
  const totalPaginas = Math.max(Math.ceil(totalItens / limite), 1);
  const registrosPagina = (resultado?.pagina || []).map(({ _id, ...registro }) => (
    visao === "produtos" ? { produtoId: _id, ...registro } : { _id, ...registro }
  ));

  return {
    visao,
    resumo: resultado?.resumo?.[0] || { quantidadeFaltante: 0, quantidadePedidos: 0, quantidadeProdutos: 0 },
    registros: registrosPagina,
    paginacao: {
      paginaAtual: Math.min(pagina, totalPaginas),
      limite,
      totalItens,
      totalPaginas,
      temProximaPagina: pagina < totalPaginas,
    },
    filtros: { busca, ordenar },
  };
};
