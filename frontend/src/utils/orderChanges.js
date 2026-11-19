// Texto curto de cada alteração relevante para a Logística (sem valores).
export const describeOrderChange = (entry = {}) => {
  const lines = (entry.itens || []).flatMap((item) => {
    if (item.tipo === "adicionado") return [`${item.nomeProduto}: incluído com ${item.quantidadeNova} un.`];
    const separado = Number(item.quantidadeSeparadaNoMomento || 0);
    if (item.tipo === "removido") {
      return [`${item.nomeProduto}: removido (antes ${item.quantidadeAnterior} un.)${separado > 0 ? ` — devolver ao estoque ${separado} un. já separadas` : ""}`];
    }
    if (item.tipo === "quantidade_alterada") {
      const excedente = separado - Number(item.quantidadeNova);
      return [`${item.nomeProduto}: ${item.quantidadeAnterior} → ${item.quantidadeNova} un.${excedente > 0 ? ` — ${separado} já separadas, devolver ${excedente} un.` : ""}`];
    }
    return [];
  });
  if (entry.observacaoAlterada) lines.push("Observação do pedido alterada");
  return lines;
};

export const ORDER_CHANGE_FILTER_PARAM = "alterados";
