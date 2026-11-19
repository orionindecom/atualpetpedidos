import Pedido from "../models/Pedido.js";
import ContadorPedido from "../models/ContadorPedido.js";

const formatarDataPedido = (data) => {
  const dia = String(data.getDate()).padStart(2, "0");
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const ano = data.getFullYear();

  return `${dia}${mes}${ano}`;
};

export const prefixoNumeroPedido = (data = new Date()) => `AP-${formatarDataPedido(data)}-`;

// Maior sequencial já emitido no dia. Usa o valor numérico, e não a ordem
// alfabética, para continuar correto acima de 9999 pedidos no mesmo dia.
const maiorSequencialEmitido = async (prefixo) => {
  const [resultado] = await Pedido.aggregate([
    { $match: { numeroPedido: { $regex: `^${prefixo}\\d+$` } } },
    { $project: { seq: { $toLong: { $substrCP: ["$numeroPedido", prefixo.length, 12] } } } },
    { $group: { _id: null, seq: { $max: "$seq" } } },
  ]).option({ maxTimeMS: 5000 });
  return Number(resultado?.seq || 0);
};

/**
 * Gera o próximo número do dia com incremento atômico.
 * `sincronizar` alinha o contador com os pedidos já gravados; é usado após uma
 * colisão (ex.: primeiro pedido do dia logo após a implantação do contador).
 */
export const gerarNumeroPedido = async ({ sincronizar = false, data = new Date() } = {}) => {
  const prefixo = prefixoNumeroPedido(data);

  // Primeiro uso do dia (ou da implantação): o contador nasce já alinhado aos
  // números emitidos. $max é idempotente para chamadas simultâneas.
  if (sincronizar || !(await ContadorPedido.exists({ _id: prefixo }))) {
    const emitido = await maiorSequencialEmitido(prefixo);
    await ContadorPedido.updateOne(
      { _id: prefixo },
      { $max: { seq: emitido } },
      { upsert: true }
    );
  }

  const contador = await ContadorPedido.findOneAndUpdate(
    { _id: prefixo },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: false }
  ).lean();

  return `${prefixo}${String(contador.seq).padStart(4, "0")}`;
};
