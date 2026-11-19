import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import api from "../../api/axios";
import {
  FilterToolbar,
  PaginationControls,
} from "../../components/ListControls/ListControls";
import Navbar from "../../components/Navbar/Navbar";
import OperatorIdentificationModal from "../../components/OperatorIdentification/OperatorIdentificationModal";
import OrderDetailModal from "../../components/OrderDetails/OrderDetailModal";
import { abrirOuBaixarPdfSeparacao } from "../../utils/pdfPedido";
import {
  formatOrderDate,
  formatOrderDateTime,
  formatOrderStatus,
  ORDER_STATUS,
} from "../../utils/orderLogistics";
import {
  buildConferencePayload,
  buildLogisticsClosingPayload,
  buildOrderOperationsForm,
  buildOrderOperationsPayload,
  updateOrderSeparationForm,
} from "../../utils/orderOperations";
import { createLatestRequestGuard, REFRESH_INTERVALS, subscribeOrderUpdates } from "../../utils/productionDemandUpdates";
import styles from "./LogisticaPedidos.module.css";

const emptyPagination = {
  paginaAtual: 1,
  totalPaginas: 1,
  totalItens: 0,
  temProximaPagina: false,
};

function LogisticaPedidos() {
  const [searchParams, setSearchParams] = useSearchParams();
  const aguardandoAcaoParam = searchParams.get("aguardandoAcao") === "true";
  const alteradosParam = searchParams.get("alterados") === "true";
  const initialFilters = useMemo(() => ({
    busca: "",
    status: "",
    dataInicio: "",
    dataFim: "",
    aguardandoAcao: aguardandoAcaoParam,
    alterados: alteradosParam,
  }), [aguardandoAcaoParam, alteradosParam]);
  const [draftFilters, setDraftFilters] = useState(initialFilters);
  const [filters, setFilters] = useState(initialFilters);
  const [pagina, setPagina] = useState(1);
  const [pedidos, setPedidos] = useState([]);
  const [paginacao, setPaginacao] = useState(emptyPagination);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState(null);
  const [transitions, setTransitions] = useState([]);
  const [form, setForm] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conferenceBusy, setConferenceBusy] = useState(false);
  const [logisticsClosingBusy, setLogisticsClosingBusy] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [detailFeedback, setDetailFeedback] = useState(null);
  const [operators, setOperators] = useState([]);
  const [operatorContext, setOperatorContext] = useState(null);
  const [identification, setIdentification] = useState(null);
  const [identificationBusy, setIdentificationBusy] = useState(false);
  const [identificationFeedback, setIdentificationFeedback] = useState("");
  const [acknowledgingChange, setAcknowledgingChange] = useState(false);
  const [confirmingStockReturn, setConfirmingStockReturn] = useState("");
  const [linkedOrderHandled, setLinkedOrderHandled] = useState("");
  const [appliedLinkFilters, setAppliedLinkFilters] = useState(initialFilters);

  // Links do dashboard trocam os filtros na mesma tela, sem recarregar a página.
  if (appliedLinkFilters !== initialFilters) {
    setAppliedLinkFilters(initialFilters);
    setDraftFilters(initialFilters);
    setFilters(initialFilters);
    setPagina(1);
  }

  const requestOperators = useCallback(async () => {
    const response = await api.get("/logistica/operadores");
    setOperators(response.data || []);
    return response.data || [];
  }, []);

  const requestOrders = useCallback(({ signal } = {}) => (
    api.get("/logistica/pedidos", {
      signal,
      params: {
        pagina,
        limite: 20,
        ...filters,
        aguardandoAcao: filters.aguardandoAcao || undefined,
        alterados: filters.alterados || undefined,
      },
    })
  ), [filters, pagina]);

  useEffect(() => {
    let active = true;
    api.get("/logistica/operadores")
      .then((response) => {
        if (active) setOperators(response.data || []);
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.response?.data?.message || "Não foi possível carregar os operadores");
        }
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    requestOrders({ signal: controller.signal })
      .then((response) => {
        if (!active) return;
        // Backend sem suporte ao filtro devolveria todos os pedidos como se fossem alterados.
        if (filters.alterados && response.data.filtros?.alterados !== true) {
          setPedidos([]);
          setPaginacao(emptyPagination);
          setError("O filtro de pedidos alterados ainda não está disponível no servidor. Atualize a página em instantes.");
          return;
        }
        setPedidos(response.data.pedidos || []);
        setPaginacao(response.data.paginacao || emptyPagination);
        setError("");
      })
      .catch((requestError) => {
        if (active && requestError.code !== "ERR_CANCELED") {
          setError(requestError.response?.data?.message || "Não foi possível carregar os pedidos");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [filters.alterados, requestOrders]);

  // Pedidos alterados ou avançados por outras pessoas aparecem sem recarregar a página.
  useEffect(() => {
    let active = true;
    const guard = createLatestRequestGuard();
    const refresh = () => {
      const current = guard.next();
      return requestOrders()
        .then((response) => {
          if (!active || !current()) return;
          if (filters.alterados && response.data.filtros?.alterados !== true) return;
          setPedidos(response.data.pedidos || []);
          setPaginacao(response.data.paginacao || emptyPagination);
        })
        .catch(() => { /* A próxima revalidação tenta novamente. */ });
    };
    const unsubscribe = subscribeOrderUpdates(refresh, { intervalMs: REFRESH_INTERVALS.logisticaPedidos });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [filters.alterados, requestOrders]);

  const applyFilters = (event) => {
    event.preventDefault();
    setLoading(true);
    setPagina(1);
    setFilters(draftFilters);
  };

  const clearFilters = () => {
    const empty = {
      busca: "",
      status: "",
      dataInicio: "",
      dataFim: "",
      aguardandoAcao: false,
      alterados: false,
    };
    if (searchParams.has("alterados") || searchParams.has("aguardandoAcao")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("alterados");
      nextParams.delete("aguardandoAcao");
      setSearchParams(nextParams, { replace: true });
    }
    setDraftFilters(empty);
    setLoading(true);
    setFilters(empty);
    setPagina(1);
  };

  const openOrder = (pedido) => {
    setError("");
    setIdentificationFeedback("");
    setIdentification({
      pedidoId: pedido._id,
      orderNumber: pedido.numeroPedido,
      reauthentication: false,
    });
  };

  // Abertura direta (ex.: pedido afetado na Necessidade de Produção) passa pela identificação do operador.
  const linkedOrderId = searchParams.get("pedido") || "";
  const linkedOrderNumber = searchParams.get("numero") || "selecionado";
  if (linkedOrderId && linkedOrderHandled !== linkedOrderId && !identification && !detail) {
    setLinkedOrderHandled(linkedOrderId);
    setIdentificationFeedback("");
    setIdentification({ pedidoId: linkedOrderId, orderNumber: linkedOrderNumber, reauthentication: false });
  }

  const identifyOperator = async ({ operatorId, pin }) => {
    if (!identification) return false;
    setIdentificationBusy(true);
    setDetailLoading(!identification.reauthentication);
    setIdentificationFeedback("");
    try {
      const identificationResponse = await api.post(
        `/logistica/pedidos/${identification.pedidoId}/identificar`,
        { operadorId: operatorId, pin }
      );
      const nextContext = {
        token: identificationResponse.data.contextoOperacional,
        operator: identificationResponse.data.operador,
      };

      if (identification.reauthentication && detail?._id === identification.pedidoId) {
        setOperatorContext(nextContext);
        setIdentification(null);
        setDetailFeedback({
          type: "success",
          message: `Operador ${nextContext.operator.nome} identificado novamente.`,
        });
        return true;
      }

      const response = await api.get(`/logistica/pedidos/${identification.pedidoId}`, {
        headers: { "X-Operador-Contexto": nextContext.token },
      });
      setOperatorContext(nextContext);
      setDetail(response.data.pedido);
      setTransitions(response.data.transicoesPermitidas || []);
      setForm(buildOrderOperationsForm(response.data.pedido));
      setDetailFeedback(null);
      setIdentification(null);
      return true;
    } catch (requestError) {
      setIdentificationFeedback(
        requestError.response?.data?.message || "Não foi possível identificar o operador"
      );
      return false;
    } finally {
      setIdentificationBusy(false);
      setDetailLoading(false);
    }
  };

  const requireNewIdentification = (requestError, fallbackMessage) => {
    if (requestError.response?.status !== 428 || !detail) return false;

    const message = requestError.response?.data?.message || fallbackMessage;
    setOperatorContext(null);
    setDetailFeedback({ type: "error", message });
    setIdentificationFeedback(message);
    setIdentification({
      pedidoId: detail._id,
      orderNumber: detail.numeroPedido,
      reauthentication: true,
    });
    requestOperators().catch(() => {});
    return true;
  };

  const closeOrder = () => {
    if (searchParams.has("pedido")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("pedido");
      nextParams.delete("numero");
      setSearchParams(nextParams, { replace: true });
    }
    setDetail(null);
    setForm(null);
    setTransitions([]);
    setDetailFeedback(null);
    setOperatorContext(null);
    setIdentification(null);
    setIdentificationFeedback("");
  };

  const updateField = (field, value) => {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const updateSeparation = (produtoId, value) => {
    setForm((current) => updateOrderSeparationForm(current, produtoId, value));
  };

  const updateConference = (produtoId, value) => {
    setForm((current) => ({
      ...current,
      conferencia: { ...current.conferencia, [produtoId]: value },
    }));
  };

  const runConferenceAction = async (body) => {
    setConferenceBusy(true);
    setDetailFeedback(null);
    try {
      const response = await api.patch(`/logistica/pedidos/${detail._id}`, body, {
        headers: { "X-Operador-Contexto": operatorContext?.token },
      });
      setDetail(response.data.pedido);
      setTransitions(response.data.transicoesPermitidas || []);
      setForm(buildOrderOperationsForm(response.data.pedido));
      setDetailFeedback({ type: "success", message: response.data.message });
      const listResponse = await requestOrders();
      setPedidos(listResponse.data.pedidos || []);
      setPaginacao(listResponse.data.paginacao || emptyPagination);
    } catch (requestError) {
      if (requireNewIdentification(
        requestError,
        "Identifique-se novamente para registrar a conferência"
      )) return;
      setDetailFeedback({
        type: "error",
        message: requestError.response?.data?.message || "Não foi possível registrar a conferência",
      });
    } finally {
      setConferenceBusy(false);
    }
  };

  const startConference = () => runConferenceAction({
    versaoPedido: Number(detail.__v || 0),
    conferencia: { acao: "iniciar" },
  });

  const completeConference = () => runConferenceAction(
    buildConferencePayload(detail, form)
  );

  const saveLogisticsClosing = async () => {
    const quantity = Number(form.quantidadeVolumes);
    const weight = Number(String(form.pesoTotalKg).trim().replace(",", "."));
    if (
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(weight) ||
      weight <= 0 ||
      !form.observacaoVolumes.trim()
    ) {
      setDetailFeedback({
        type: "error",
        message: "Informe uma quantidade inteira de volumes, peso maior que zero e a descrição das caixas.",
      });
      return;
    }

    setLogisticsClosingBusy(true);
    setDetailFeedback(null);
    try {
      const response = await api.patch(
        `/logistica/pedidos/${detail._id}`,
        buildLogisticsClosingPayload(form),
        { headers: { "X-Operador-Contexto": operatorContext?.token } }
      );
      setDetail(response.data.pedido);
      setTransitions(response.data.transicoesPermitidas || []);
      setForm(buildOrderOperationsForm(response.data.pedido));
      setDetailFeedback({ type: "success", message: response.data.message });
      const listResponse = await requestOrders();
      setPedidos(listResponse.data.pedidos || []);
      setPaginacao(listResponse.data.paginacao || emptyPagination);
    } catch (requestError) {
      if (requireNewIdentification(
        requestError,
        "Identifique-se novamente para concluir o fechamento logístico"
      )) return;
      setDetailFeedback({
        type: "error",
        message: requestError.response?.data?.message || "Não foi possível salvar o fechamento logístico",
      });
    } finally {
      setLogisticsClosingBusy(false);
    }
  };

  const saveOrder = async (event) => {
    event.preventDefault();
    setSaving(true);
    setDetailFeedback(null);
    try {
      const payload = buildOrderOperationsPayload(detail, form);
      const response = await api.patch(`/logistica/pedidos/${detail._id}`, payload, {
        headers: { "X-Operador-Contexto": operatorContext?.token },
      });
      setDetail(response.data.pedido);
      setTransitions(response.data.transicoesPermitidas || []);
      setForm(buildOrderOperationsForm(response.data.pedido));
      setDetailFeedback({ type: "success", message: response.data.message });
      const listResponse = await requestOrders();
      setPedidos(listResponse.data.pedidos || []);
      setPaginacao(listResponse.data.paginacao || emptyPagination);
    } catch (requestError) {
      if (requireNewIdentification(
        requestError,
        "Identifique-se novamente para atualizar o pedido"
      )) return;
      setDetailFeedback({
        type: "error",
        message: requestError.response?.data?.message || "Não foi possível atualizar o pedido",
      });
    } finally {
      setSaving(false);
    }
  };

  const acknowledgeChange = async () => {
    if (!detail?.alertaLogistica || acknowledgingChange) return;
    setAcknowledgingChange(true);
    setDetailFeedback(null);
    try {
      const response = await api.post(
        `/logistica/pedidos/${detail._id}/alteracoes/ciencia`,
        { revisao: detail.alertaLogistica.revisao },
        { headers: { "X-Operador-Contexto": operatorContext?.token } }
      );
      setDetail(response.data.pedido);
      setTransitions(response.data.transicoesPermitidas || []);
      setForm(buildOrderOperationsForm(response.data.pedido));
      setDetailFeedback({ type: "success", message: response.data.message });
      const listResponse = await requestOrders();
      setPedidos(listResponse.data.pedidos || []);
      setPaginacao(listResponse.data.paginacao || emptyPagination);
    } catch (requestError) {
      if (requireNewIdentification(
        requestError,
        "Identifique-se novamente para conferir a alteração"
      )) return;
      // Nova alteração chegou: mostra os dados atuais antes de nova confirmação.
      const atualizado = requestError.response?.data?.pedido;
      if (atualizado) {
        setDetail(atualizado);
        setForm(buildOrderOperationsForm(atualizado));
      }
      setDetailFeedback({
        type: "error",
        message: requestError.response?.data?.message || "Não foi possível registrar a conferência da alteração",
      });
    } finally {
      setAcknowledgingChange(false);
    }
  };

  const confirmStockReturn = async (devolucao) => {
    if (!detail || confirmingStockReturn) return;
    setConfirmingStockReturn(String(devolucao._id));
    setDetailFeedback(null);
    try {
      const response = await api.post(
        `/logistica/pedidos/${detail._id}/devolucoes/${devolucao._id}/confirmar`,
        {},
        { headers: { "X-Operador-Contexto": operatorContext?.token } }
      );
      setDetail(response.data.pedido);
      setTransitions(response.data.transicoesPermitidas || []);
      setForm(buildOrderOperationsForm(response.data.pedido));
      setDetailFeedback({ type: "success", message: response.data.message });
    } catch (requestError) {
      if (requireNewIdentification(requestError, "Identifique-se novamente para confirmar a devolução")) return;
      setDetailFeedback({
        type: "error",
        message: requestError.response?.data?.message || "Não foi possível confirmar a devolução",
      });
    } finally {
      setConfirmingStockReturn("");
    }
  };

  const downloadSeparationPdf = async () => {
    setDownloadingPdf(true);
    try {
      await abrirOuBaixarPdfSeparacao({
        pedidoId: detail._id,
        numeroPedido: detail.numeroPedido,
        contextoOperacional: operatorContext?.token,
      });
    } catch (requestError) {
      if (requireNewIdentification(
        requestError,
        "Identifique-se novamente para acessar o PDF"
      )) return;
      setDetailFeedback({ type: "error", message: "Não foi possível baixar o PDF de separação." });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const activeFilterCount = [
    filters.status,
    filters.dataInicio,
    filters.dataFim,
    filters.aguardandoAcao,
    filters.alterados,
  ].filter(Boolean).length;

  return (
    <>
      <Navbar />
      <main className={styles.container}>
        <header className={styles.pageHeader}>
          <span>Operação</span>
          <h1>Pedidos</h1>
          <p>Consulte a fila, registre a separação e avance o fluxo operacional.</p>
        </header>

        <FilterToolbar
          activeFilterCount={activeFilterCount}
          searchLabel="Buscar pedidos"
          searchPlaceholder="Número do pedido ou cliente"
          searchValue={draftFilters.busca}
          onSearchChange={(event) => setDraftFilters((current) => ({
            ...current,
            busca: event.target.value,
          }))}
          onSubmit={applyFilters}
          onClear={clearFilters}
        >
          <select
            className={styles.statusFilter}
            aria-label="Filtrar por status"
            value={draftFilters.status}
            onChange={(event) => setDraftFilters((current) => ({
              ...current,
              status: event.target.value,
            }))}
          >
            <option value="">Todos os status</option>
            {ORDER_STATUS.filter((status) => status !== "aguardando_aprovacao").map((status) => (
              <option key={status} value={status}>{formatOrderStatus(status)}</option>
            ))}
          </select>
          <input
            className={styles.filterInput}
            aria-label="Data inicial"
            type="date"
            value={draftFilters.dataInicio}
            onChange={(event) => setDraftFilters((current) => ({
              ...current,
              dataInicio: event.target.value,
            }))}
          />
          <input
            className={styles.filterInput}
            aria-label="Data final"
            type="date"
            value={draftFilters.dataFim}
            onChange={(event) => setDraftFilters((current) => ({
              ...current,
              dataFim: event.target.value,
            }))}
          />
          <label className={styles.quickFilter}>
            <input
              type="checkbox"
              checked={draftFilters.aguardandoAcao}
              onChange={(event) => setDraftFilters((current) => ({
                ...current,
                aguardandoAcao: event.target.checked,
              }))}
            />
            Aguardando ação
          </label>
          <label className={styles.quickFilter} data-variant="changed">
            <input
              type="checkbox"
              checked={draftFilters.alterados}
              onChange={(event) => setDraftFilters((current) => ({
                ...current,
                alterados: event.target.checked,
              }))}
            />
            Somente pedidos alterados
          </label>
        </FilterToolbar>

        {filters.alterados && (
          <div className={styles.changedFilterNotice} role="status">
            <div>
              <strong>Filtro ativo: somente pedidos alterados</strong>
              <span>Abra cada pedido, confira itens e quantidades atuais e marque a alteração como conferida.</span>
            </div>
            <button type="button" onClick={clearFilters}>Ver todos os pedidos</button>
          </div>
        )}

        <div className={styles.resultHeader}>
          <strong>
            {paginacao.totalItens} {paginacao.totalItens === 1 ? "pedido" : "pedidos"}
            {filters.alterados ? (paginacao.totalItens === 1 ? " alterado" : " alterados") : ""}
          </strong>
          {loading && <span>Atualizando...</span>}
        </div>

        {error && <div className={styles.stateBox} role="alert">{error}</div>}
        {!loading && !error && pedidos.length === 0 && (
          <div className={styles.stateBox}>
            {filters.alterados
              ? "Nenhum pedido com alteração pendente de conferência."
              : "Nenhum pedido encontrado para os filtros aplicados."}
          </div>
        )}

        <section className={styles.orderList} aria-label="Lista de pedidos">
          {pedidos.map((pedido) => (
            <article key={pedido._id} className={styles.orderCard} data-changed={pedido.alteracaoLogisticaPendente || undefined}>
              <div className={styles.orderIdentity}>
                <strong>{pedido.numeroPedido}</strong>
                <span>{pedido.nomeFantasiaCliente || pedido.razaoSocialCliente || "Cliente"}</span>
                {pedido.alteracaoLogisticaPendente && (
                  <span
                    className={styles.changedBadge}
                    title={pedido.alertaLogistica?.ultimaAlteracaoEm ? `Última alteração em ${formatOrderDateTime(pedido.alertaLogistica.ultimaAlteracaoEm)}` : undefined}
                  >
                    Alteração não conferida
                  </span>
                )}
              </div>
              <div className={styles.orderMeta}>
                <span>{formatOrderDate(pedido.dataPedido || pedido.createdAt)}</span>
                <span>{pedido.quantidadeItens} itens</span>
              </div>
              <span className={styles.statusBadge} data-status={pedido.status}>
                {formatOrderStatus(pedido.status)}
              </span>
              <div className={styles.operationalMeta}>
                {pedido.conferencia?.status && (
                  <span>Conferência: {pedido.conferencia.status.replaceAll("_", " ")}</span>
                )}
                {pedido.fechamentoLogisticoObrigatorio && (
                  <span>Fechamento: {pedido.fechamentoLogistico?.preenchidoEm ? "concluído" : "pendente"}</span>
                )}
                {["faturado", "enviado", "entregue"].includes(pedido.status) && (
                  <>
                    <span>NF: {pedido.numeroNotaFiscal || "-"}</span>
                    <span>{pedido.transportadora || "Transportadora não informada"}</span>
                  </>
                )}
              </div>
              <button type="button" onClick={() => openOrder(pedido)} disabled={detailLoading}>
                Abrir pedido
              </button>
            </article>
          ))}
        </section>

        <PaginationControls
          currentPage={paginacao.paginaAtual}
          totalPages={paginacao.totalPaginas}
          disabled={loading}
          onPrevious={() => {
            setLoading(true);
            setPagina((current) => Math.max(current - 1, 1));
          }}
          onNext={() => {
            setLoading(true);
            setPagina((current) => current + 1);
          }}
        />
      </main>

      {detail && form && (
        <OrderDetailModal
          showPrices={false}
          detail={detail}
          form={form}
          transitions={transitions}
          saving={saving}
          conferenceBusy={conferenceBusy}
          logisticsClosingBusy={logisticsClosingBusy}
          downloadingPdf={downloadingPdf}
          feedback={detailFeedback}
          activeOperator={operatorContext?.operator}
          onClose={closeOrder}
          onSubmit={saveOrder}
          onFieldChange={updateField}
          onSeparationChange={updateSeparation}
          onConferenceChange={updateConference}
          onStartConference={startConference}
          onCompleteConference={completeConference}
          onSaveLogisticsClosing={saveLogisticsClosing}
          onDownloadSeparationPdf={downloadSeparationPdf}
          onAcknowledgeChange={acknowledgeChange}
          acknowledgingChange={acknowledgingChange}
          onConfirmStockReturn={confirmStockReturn}
          confirmingStockReturn={confirmingStockReturn}
        />
      )}

      {identification && (
        <OperatorIdentificationModal
          key={`${identification.pedidoId}-${identification.reauthentication ? "renew" : "open"}`}
          orderNumber={identification.orderNumber}
          operators={operators}
          loading={identificationBusy}
          feedback={identificationFeedback}
          onClose={() => {
            setIdentification(null);
            setIdentificationFeedback("");
          }}
          onContinue={identifyOperator}
        />
      )}
    </>
  );
}

export default LogisticaPedidos;
