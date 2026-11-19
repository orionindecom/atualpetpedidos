import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../api/axios";
import Navbar from "../../components/Navbar/Navbar";
import PageHeader from "../../components/PageHeader/PageHeader";
import { FilterToolbar, PaginationControls } from "../../components/ListControls/ListControls";
import { getAuthSession } from "../../utils/authSession";
import { formatOrderDate, formatOrderStatus } from "../../utils/orderLogistics";
import { REFRESH_INTERVALS, subscribeProductionDemandUpdates } from "../../utils/productionDemandUpdates";
import {
  buildProductionDemandParams,
  normalizeProductionDemandResponse,
  productionDemandOrderLink,
  PRODUCTION_DEMAND_SORTS,
} from "../../utils/productionDemand";
import dashboard from "../LogisticaDashboard/LogisticaDashboard.module.css";
import orders from "../AdminPedidos/AdminPedidos.module.css";
import styles from "./NecessidadeProducao.module.css";

const numero = (value) => Number(value || 0).toLocaleString("pt-BR");
const LIMITE = 12;

function ChangedTag() {
  return <span className={styles.changedTag}>Alterado</span>;
}

function OrderLink({ perfil, pedidoId, numeroPedido }) {
  return (
    <Link className={styles.orderLink} to={productionDemandOrderLink(perfil, { pedidoId, numeroPedido })}>
      Abrir pedido<span className={styles.visuallyHidden}> {numeroPedido}</span>
    </Link>
  );
}

// Detalhe do produto: exatamente em quais pedidos ele está faltando.
function ProductOrders({ produto, perfil }) {
  return (
    <div className={styles.detail} id={`demand-product-${produto.produtoId}`}>
      <div className={styles.detailHead} aria-hidden="true">
        <span>Pedido</span><span>Distribuidor</span><span>Pedido</span><span>Separado</span><span>Falta</span><span />
      </div>
      <ul className={styles.detailList} aria-label={`Pedidos com falta de ${produto.nomeProduto}`}>
        {produto.pedidos.map((pedido) => (
          <li key={pedido.pedidoId} className={styles.detailRow}>
            <span className={styles.detailOrder}>
              <strong>{pedido.numeroPedido}</strong>
              {pedido.alteracaoPendente && <ChangedTag />}
            </span>
            <span className={styles.detailClient} data-label="Distribuidor">{pedido.cliente}</span>
            <span data-label="Pedido">{numero(pedido.quantidadeSolicitada)}</span>
            <span data-label="Separado">{numero(pedido.quantidadeSeparada)}</span>
            <span data-label="Falta" className={styles.shortage}>{numero(pedido.quantidadeFaltante)}</span>
            <span className={styles.detailAction}><OrderLink perfil={perfil} pedidoId={pedido.pedidoId} numeroPedido={pedido.numeroPedido} /></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function OrderItems({ pedido }) {
  return (
    <div className={styles.detail} id={`demand-order-${pedido._id}`}>
      <div className={styles.detailHead} data-variant="items" aria-hidden="true">
        <span>Produto</span><span>Pedido</span><span>Separado</span><span>Falta</span>
      </div>
      <ul className={styles.detailList} aria-label={`Produtos faltantes no pedido ${pedido.numeroPedido}`}>
        {pedido.itens.map((item) => (
          <li key={item.produtoId} className={styles.detailRow} data-variant="items">
            <span className={styles.detailOrder}><strong>{item.nomeProduto}</strong></span>
            <span data-label="Pedido">{numero(item.quantidadeSolicitada)}</span>
            <span data-label="Separado">{numero(item.quantidadeSeparada)}</span>
            <span data-label="Falta" className={styles.shortage}>{numero(item.quantidadeFaltante)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NecessidadeProducao() {
  const perfil = getAuthSession()?.usuario?.tipo;
  const [view, setView] = useState("produtos");
  const [ordenar, setOrdenar] = useState("falta");
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [expanded, setExpanded] = useState(() => new Set());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const proxima = busca.trim();
      if (proxima !== buscaAplicada) {
        setBuscaAplicada(proxima);
        setPage(1);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [busca, buscaAplicada]);

  useEffect(() => {
    let controller;
    const carregar = () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      return api.get("/logistica/necessidade-producao", {
        signal: request.signal,
        params: buildProductionDemandParams({ view, ordenar, busca: buscaAplicada, pagina: page, limite: LIMITE }),
      })
        .then((response) => {
          if (request.signal.aborted) return;
          const normalizado = normalizeProductionDemandResponse(response.data, { view, ordenar, busca: buscaAplicada, pagina: page, limite: LIMITE });
          setData(normalizado);
          setError("");
          // Página removida por atualização (ex.: faltas resolvidas): volta à última existente.
          const totalPaginas = normalizado.paginacao?.totalPaginas || 1;
          if (page > totalPaginas) setPage(totalPaginas);
        })
        .catch((requestError) => {
          if (!request.signal.aborted) setError(requestError.response?.data?.message || "Não foi possível carregar a necessidade de produção. Tente atualizar.");
        })
        .finally(() => { if (!request.signal.aborted) setLoading(false); });
    };
    carregar();
    const unsubscribe = subscribeProductionDemandUpdates(carregar, window, { intervalMs: REFRESH_INTERVALS.necessidadeProducao });
    return () => { unsubscribe(); controller?.abort(); };
  }, [view, ordenar, buscaAplicada, page, reload]);

  const trocarVisao = (proxima) => {
    if (proxima === view) return;
    setView(proxima);
    setOrdenar("falta");
    setPage(1);
    setExpanded(new Set());
    setData(null);
    setLoading(true);
  };

  const alternar = (id) => setExpanded((atual) => {
    const proximo = new Set(atual);
    if (proximo.has(id)) proximo.delete(id); else proximo.add(id);
    return proximo;
  });

  const atualizar = () => {
    setLoading(true);
    setError("");
    setReload((value) => value + 1);
  };

  const registros = data?.visao === view ? data.registros || [] : [];
  const paginacao = data?.paginacao || { paginaAtual: 1, totalPaginas: 1, totalItens: 0 };
  const resumo = data?.resumo;

  return (
    <>
      <Navbar />
      <main className={dashboard.container}>
        <PageHeader eyebrow="Operação" title="Necessidade de Produção"
          description="Veja as faltas identificadas na separação, quais produtos priorizar e em quais pedidos cada um está faltando."
          action={<button className={styles.button} disabled={loading} onClick={atualizar}>{loading ? "Atualizando..." : "Atualizar"}</button>}
        />
        <p className={styles.note}>
          Considera somente pedidos em separação: quantidade pedida menos quantidade separada.
          Itens ainda sem separação informada entram com toda a quantidade pedida. Atualização automática a cada 30 segundos com a página aberta.
        </p>

        {resumo && (
          <section className={dashboard.metrics} aria-label="Resumo da necessidade">
            <article><span>Unidades faltantes</span><strong>{numero(resumo.quantidadeFaltante)}</strong><small>Faltas identificadas na separação</small></article>
            <article><span>Produtos com necessidade</span><strong>{numero(resumo.quantidadeProdutos)}</strong><small>Consolidados entre todos os pedidos</small></article>
            <article><span>Pedidos com pendências</span><strong>{numero(resumo.quantidadePedidos)}</strong><small>Em separação com unidades faltantes</small></article>
          </section>
        )}

        <div className={styles.views} role="group" aria-label="Visualização da necessidade">
          {[["produtos", "Faltantes por produto"], ["pedidos", "Faltantes por pedido"]].map(([key, label]) => (
            <button key={key} type="button" className={styles.button} aria-pressed={view === key} onClick={() => trocarVisao(key)}>{label}</button>
          ))}
        </div>

        <FilterToolbar
          activeFilterCount={ordenar !== "falta" ? 1 : 0}
          searchLabel={view === "produtos" ? "Buscar produto ou pedido" : "Buscar pedido, distribuidor ou produto"}
          searchPlaceholder={view === "produtos" ? "Produto ou número do pedido" : "Número do pedido, distribuidor ou produto"}
          searchValue={busca}
          onSearchChange={(event) => setBusca(event.target.value)}
          onSubmit={(event) => {
            event.preventDefault();
            setBuscaAplicada(busca.trim());
            setPage(1);
          }}
          onClear={() => {
            setBusca("");
            setBuscaAplicada("");
            setOrdenar("falta");
            setPage(1);
          }}
        >
          <label className={styles.sortField}>
            <span>Ordenar por</span>
            <select value={ordenar} onChange={(event) => { setOrdenar(event.target.value); setPage(1); }}>
              {PRODUCTION_DEMAND_SORTS[view].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </FilterToolbar>

        <div className={styles.resultHeader} role="status">
          <strong>
            {numero(paginacao.totalItens)} {view === "produtos"
              ? (paginacao.totalItens === 1 ? "produto" : "produtos")
              : (paginacao.totalItens === 1 ? "pedido" : "pedidos")}
            {buscaAplicada ? ` para "${buscaAplicada}"` : ""}
          </strong>
          {loading && data && <span>Atualizando...</span>}
        </div>

        {error ? <div className={dashboard.stateBox} role="alert">{error}</div> : loading && !data ? (
          <div className={dashboard.loadingGrid} role="status" aria-label="Carregando necessidade de produção">
            <div /><div /><div />
          </div>
        ) : registros.length === 0 ? (
          <section className={dashboard.queue}>
            <p className={dashboard.empty}>
              {buscaAplicada ? "Nenhum resultado para a busca." : "Nenhuma falta identificada nos pedidos com separação iniciada."}
            </p>
          </section>
        ) : view === "produtos" ? (
          <ol className={styles.rows} aria-label="Faltantes por produto" start={(paginacao.paginaAtual - 1) * LIMITE + 1}>
            {registros.map((produto, index) => {
              const posicao = (paginacao.paginaAtual - 1) * LIMITE + index + 1;
              const aberto = expanded.has(produto.produtoId);
              const prioridade = ordenar === "falta" && !buscaAplicada && posicao <= 3;
              return (
                <li key={produto.produtoId} className={styles.row} data-open={aberto} data-priority={prioridade}>
                  <div className={styles.summary}>
                    <div className={styles.identity}>
                      <span className={styles.rank}>{posicao}º</span>
                      <div>
                        <h2>{produto.nomeProduto}</h2>
                        <span className={styles.meta}>
                          {[produto.linha, produto.categoria].filter(Boolean).join(" · ") || "Produto"}
                          {prioridade && <span className={styles.priority}>Prioridade</span>}
                        </span>
                      </div>
                    </div>
                    <div className={styles.figure}><span>Falta</span><strong>{numero(produto.quantidadeFaltante)}</strong><small>unidades</small></div>
                    <div className={styles.figure}><span>Pedidos afetados</span><strong>{numero(produto.quantidadePedidos)}</strong></div>
                    <button type="button" className={styles.toggle} aria-expanded={aberto}
                      aria-controls={`demand-product-${produto.produtoId}`} onClick={() => alternar(produto.produtoId)}>
                      {aberto ? "Ocultar pedidos" : `Ver pedidos (${produto.quantidadePedidos})`}
                    </button>
                  </div>
                  {aberto && <ProductOrders produto={produto} perfil={perfil} />}
                </li>
              );
            })}
          </ol>
        ) : (
          <ul className={styles.rows} aria-label="Faltantes por pedido">
            {registros.map((pedido) => {
              const aberto = expanded.has(pedido._id);
              return (
                <li key={pedido._id} className={styles.row} data-open={aberto} data-changed={pedido.alteracaoPendente || undefined}>
                  <div className={styles.summary} data-variant="order">
                    <div className={styles.identity}>
                      <div>
                        <h2>{pedido.numeroPedido} {pedido.alteracaoPendente && <ChangedTag />}</h2>
                        <span className={styles.meta}>{pedido.cliente} · {formatOrderDate(pedido.criadoEm)}</span>
                      </div>
                    </div>
                    <span className={orders.statusBadge} data-status={pedido.status}>{formatOrderStatus(pedido.status)}</span>
                    <div className={styles.figure}><span>Produtos faltantes</span><strong>{numero(pedido.quantidadeProdutos)}</strong></div>
                    <div className={styles.figure}><span>Falta total</span><strong>{numero(pedido.quantidadeFaltante)}</strong><small>unidades</small></div>
                    <div className={styles.actions}>
                      <button type="button" className={styles.toggle} aria-expanded={aberto}
                        aria-controls={`demand-order-${pedido._id}`} onClick={() => alternar(pedido._id)}>
                        {aberto ? "Ocultar produtos" : "Ver produtos"}
                      </button>
                      <OrderLink perfil={perfil} pedidoId={pedido._id} numeroPedido={pedido.numeroPedido} />
                    </div>
                  </div>
                  {aberto && <OrderItems pedido={pedido} />}
                </li>
              );
            })}
          </ul>
        )}

        {paginacao.totalPaginas > 1 && (
          <PaginationControls currentPage={paginacao.paginaAtual} totalPages={paginacao.totalPaginas} disabled={loading}
            onPrevious={() => { setPage(Math.max(paginacao.paginaAtual - 1, 1)); setExpanded(new Set()); }}
            onNext={() => { setPage(paginacao.paginaAtual + 1); setExpanded(new Set()); }} />
        )}
      </main>
    </>
  );
}

export default NecessidadeProducao;
