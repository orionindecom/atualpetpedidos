import Pedido from "../models/Pedido.js";
import { calcularNecessidadeProducao, STATUS_NECESSIDADE_PRODUCAO } from "../utils/necessidadeProducao.js";
import { consultarNecessidadeProducao, NecessidadeQueryError } from "../services/necessidadeProducaoService.js";
import { sendServerError } from "../utils/validation.js";

export const obterNecessidadeProducao = async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");

    // Necessidade de Produção 2.0: consolidação, busca e paginação no banco.
    if (req.query?.visao !== undefined) {
      return res.status(200).json(await consultarNecessidadeProducao(req.query));
    }

    // Formato anterior, mantido para telas abertas durante a implantação.
    const pedidos = await Pedido.find({ status: { $in: STATUS_NECESSIDADE_PRODUCAO } })
      .select("numeroPedido clienteId nomeFantasiaCliente razaoSocialCliente nomeResponsavel status createdAt dataPedido dataEntrega retiradoEm +historicoStatus itens.produtoId itens.nomeProduto itens.quantidade itens.quantidadeSeparada")
      .lean().maxTimeMS(5000);
    return res.status(200).json(calcularNecessidadeProducao(pedidos));
  } catch (error) {
    if (error instanceof NecessidadeQueryError) {
      return res.status(400).json({ message: error.message });
    }
    return sendServerError(res, "Não foi possível carregar a necessidade de produção");
  }
};
