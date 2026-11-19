// Pedidos alterados na Logística.
//
// Uma alteração é relevante quando pode mudar o trabalho físico da equipe
// (itens incluídos, removidos ou com nova quantidade, ou observação do pedido,
// impressa na folha de separação) e acontece depois que o pedido foi liberado
// para a Logística. Mudanças de preço, de status ou de timestamps não contam.

// A partir da aprovação o pedido está na fila da Logística.
export const STATUS_FLUXO_LOGISTICO = Object.freeze([
  "aprovado",
  "novo",
  "em_analise",
  "separando",
  "separado",
  "faturado",
]);

// Pendências só aparecem enquanto ainda há trabalho logístico possível.
export const STATUS_ALERTA_ATIVO = STATUS_FLUXO_LOGISTICO;

export const pedidoNoFluxoLogistico = (status) => STATUS_FLUXO_LOGISTICO.includes(status);

const plain = (value) => (typeof value?.toObject === "function" ? value.toObject() : value);

export const alertaLogisticaPendente = (pedido) => {
  const alerta = plain(pedido?.alertaLogistica);
  return Boolean(
    alerta?.pendente === true &&
    Number(alerta.revisao || 0) > Number(alerta.revisaoConferida || 0) &&
    STATUS_ALERTA_ATIVO.includes(pedido?.status)
  );
};

export const filtroPedidosAlterados = () => ({
  "alertaLogistica.pendente": true,
  status: { $in: STATUS_ALERTA_ATIVO },
});

export const autorAlertaLogistica = (usuario = {}, operador) => ({
  usuarioId: usuario._id,
  usuarioNome: usuario.nomeResponsavel || usuario.nomeFantasia || "Usuário interno",
  usuarioTipo: usuario.tipo,
  ...(operador ? { operadorId: operador._id, operadorNome: operador.nome } : {}),
});

/**
 * Registra no documento (antes do save) uma nova alteração relevante.
 * Várias alterações seguidas mantêm um único pedido pendente, mas cada uma
 * recebe sua própria revisão e fica no histórico de alterações.
 */
export const registrarAlteracaoLogistica = ({ pedido, usuario, now = new Date() }) => {
  const atual = plain(pedido.alertaLogistica) || {};
  const revisaoAnterior = Number(atual.revisao || 0);
  const revisaoConferida = Number(atual.revisaoConferida || 0);
  const jaPendente = atual.pendente === true && revisaoAnterior > revisaoConferida;
  const revisao = revisaoAnterior + 1;

  pedido.alertaLogistica = {
    pendente: true,
    revisao,
    revisaoConferida,
    alteracoesPendentes: (jaPendente ? Number(atual.alteracoesPendentes || 0) : 0) + 1,
    primeiraAlteracaoPendenteEm: jaPendente && atual.primeiraAlteracaoPendenteEm
      ? atual.primeiraAlteracaoPendenteEm
      : now,
    ultimaAlteracaoEm: now,
    ultimaAlteracaoPor: autorAlertaLogistica(usuario),
    ...(atual.conferidoEm ? { conferidoEm: atual.conferidoEm } : {}),
    ...(atual.conferidoPor ? { conferidoPor: plain(atual.conferidoPor) } : {}),
  };

  return revisao;
};

/**
 * Atualização atômica da ciência. Só confirma a revisão que o usuário viu:
 * se outra alteração chegou nesse intervalo, nada é gravado.
 */
export const buildCienciaAlteracaoUpdate = ({ pedidoId, revisao, alteracoesConferidas, statusPedido, usuario, operador, now = new Date() }) => {
  const conferidoPor = autorAlertaLogistica(usuario, operador);
  return {
    filter: {
      _id: pedidoId,
      "alertaLogistica.pendente": true,
      "alertaLogistica.revisao": revisao,
    },
    update: {
      $set: {
        "alertaLogistica.pendente": false,
        "alertaLogistica.revisaoConferida": revisao,
        "alertaLogistica.alteracoesPendentes": 0,
        "alertaLogistica.conferidoEm": now,
        "alertaLogistica.conferidoPor": conferidoPor,
      },
      $unset: { "alertaLogistica.primeiraAlteracaoPendenteEm": "" },
      $push: {
        historicoCienciasLogistica: {
          revisao,
          alteracoesConferidas: Math.max(Number(alteracoesConferidas || 0), 1),
          conferidoEm: now,
          conferidoPor,
          statusPedido,
        },
      },
      // Invalida formulários abertos com a versão anterior do pedido.
      $inc: { __v: 1 },
    },
  };
};

// Alterações ainda não conferidas, para o aviso nos detalhes do pedido.
export const alteracoesPendentesDoPedido = (pedido) => {
  const alerta = plain(pedido?.alertaLogistica);
  if (!alertaLogisticaPendente(pedido)) return [];
  const conferida = Number(alerta.revisaoConferida || 0);
  return (pedido.historicoAlteracoes || [])
    .map(plain)
    .filter((entrada) => Number(entrada.revisaoLogistica || 0) > conferida);
};

// Devoluções ao estoque ainda não confirmadas pela Logística.
export const devolucoesEstoquePendentes = (pedido) => (pedido?.devolucoesEstoque || [])
  .map(plain)
  .filter((devolucao) => devolucao?.status === "pendente");

export const mensagemDevolucoesPendentes = (pedido, acao) => {
  const pendentes = devolucoesEstoquePendentes(pedido);
  if (pendentes.length === 0) return null;
  const lista = pendentes.slice(0, 3).map((d) => `${d.quantidade} un. de ${d.nomeProduto}`).join("; ");
  return `Confirme a devolução ao estoque (${lista}${pendentes.length > 3 ? "; e outras" : ""}) antes de ${acao}.`;
};
