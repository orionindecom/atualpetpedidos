export const PRODUCTION_DEMAND_SORTS = Object.freeze({
  produtos: [
    ["falta", "Maior falta"],
    ["pedidos", "Mais pedidos afetados"],
    ["nome", "Nome do produto"],
  ],
  pedidos: [
    ["falta", "Maior falta"],
    ["produtos", "Mais produtos faltantes"],
    ["antigos", "Pedidos mais antigos"],
    ["numero", "Número do pedido"],
  ],
});

export const buildProductionDemandParams = ({ view, ordenar, busca, pagina, limite }) => ({
  visao: view,
  ordenar,
  pagina,
  limite,
  ...(busca ? { busca } : {}),
});

// Admin abre o pedido na tela de pedidos; a Logística passa pela identificação do operador.
export const productionDemandOrderLink = (perfil, { pedidoId, numeroPedido }) => {
  if (perfil === "logistica") {
    const params = new URLSearchParams({ pedido: String(pedidoId), numero: String(numeroPedido || "") });
    return `/logistica/pedidos?${params.toString()}`;
  }
  return `/pedidos?pedido=${encodeURIComponent(String(pedidoId))}`;
};

const SORTERS = {
  produtos: {
    falta: (a, b) => b.quantidadeFaltante - a.quantidadeFaltante || a.nomeProduto.localeCompare(b.nomeProduto, "pt-BR"),
    pedidos: (a, b) => b.quantidadePedidos - a.quantidadePedidos || b.quantidadeFaltante - a.quantidadeFaltante,
    nome: (a, b) => a.nomeProduto.localeCompare(b.nomeProduto, "pt-BR"),
  },
  pedidos: {
    falta: (a, b) => b.quantidadeFaltante - a.quantidadeFaltante || String(a.numeroPedido).localeCompare(String(b.numeroPedido)),
    produtos: (a, b) => b.quantidadeProdutos - a.quantidadeProdutos || b.quantidadeFaltante - a.quantidadeFaltante,
    antigos: (a, b) => new Date(a.criadoEm) - new Date(b.criadoEm),
    numero: (a, b) => String(a.numeroPedido).localeCompare(String(b.numeroPedido)),
  },
};

/**
 * Aceita o formato novo (paginado no servidor) e o formato anterior
 * ({ produtos, pedidos, resumo }), devolvido por um backend ainda não atualizado
 * ou após rollback. Assim a tela nunca mostra "sem faltas" por incompatibilidade.
 */
export const normalizeProductionDemandResponse = (data, { view, ordenar = "falta", busca = "", pagina = 1, limite = 12 }) => {
  if (data?.registros && data.visao) return data;
  if (!Array.isArray(data?.produtos) || !Array.isArray(data?.pedidos)) {
    throw new Error("Resposta da Necessidade de Produção em formato desconhecido");
  }
  const pedidos = data.pedidos.map((pedido) => ({
    _id: pedido._id,
    numeroPedido: pedido.numeroPedido,
    cliente: pedido.cliente,
    status: pedido.status,
    criadoEm: pedido.createdAt,
    alteracaoPendente: false,
    quantidadeFaltante: pedido.quantidadeFaltante,
    quantidadeProdutos: (pedido.itens || []).length,
    itens: (pedido.itens || []).map((item) => ({
      produtoId: item.produtoId,
      nomeProduto: item.nomeProduto,
      quantidadeSolicitada: item.quantidadeSolicitada,
      quantidadeSeparada: item.quantidadeAtendida ?? 0,
      quantidadeFaltante: item.quantidadeFaltante,
    })),
  }));
  const produtos = data.produtos.map((produto) => ({
    ...produto,
    pedidos: pedidos.flatMap((pedido) => pedido.itens
      .filter((item) => String(item.produtoId) === String(produto.produtoId))
      .map((item) => ({
        pedidoId: pedido._id,
        numeroPedido: pedido.numeroPedido,
        cliente: pedido.cliente,
        status: pedido.status,
        alteracaoPendente: false,
        quantidadeSolicitada: item.quantidadeSolicitada,
        quantidadeSeparada: item.quantidadeSeparada,
        quantidadeFaltante: item.quantidadeFaltante,
      }))),
  }));
  const termo = busca.trim().toLocaleLowerCase("pt-BR");
  const contem = (value) => String(value || "").toLocaleLowerCase("pt-BR").includes(termo);
  const todos = (view === "produtos" ? produtos : pedidos)
    .filter((registro) => !termo || (view === "produtos"
      ? contem(registro.nomeProduto) || registro.pedidos.some((p) => contem(p.numeroPedido))
      : contem(registro.numeroPedido) || contem(registro.cliente) || registro.itens.some((i) => contem(i.nomeProduto))))
    .sort(SORTERS[view][ordenar] || SORTERS[view].falta);
  const totalPaginas = Math.max(Math.ceil(todos.length / limite), 1);
  const paginaAtual = Math.min(pagina, totalPaginas);
  return {
    visao: view,
    resumo: data.resumo,
    registros: todos.slice((paginaAtual - 1) * limite, paginaAtual * limite),
    paginacao: { paginaAtual, limite, totalItens: todos.length, totalPaginas, temProximaPagina: paginaAtual < totalPaginas },
    filtros: { busca, ordenar },
  };
};
