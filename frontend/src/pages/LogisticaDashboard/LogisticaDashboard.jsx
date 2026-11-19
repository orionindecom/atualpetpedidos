import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../api/axios";
import Navbar from "../../components/Navbar/Navbar";
import {
  formatOrderDate,
  formatOrderStatus,
} from "../../utils/orderLogistics";
import { REFRESH_INTERVALS, subscribeOrderUpdates } from "../../utils/productionDemandUpdates";
import styles from "./LogisticaDashboard.module.css";

const metricCards = [
  ["recebidos", "Recebidos", "Aguardando separação"],
  ["emSeparacao", "Em separação", "Em processamento"],
  ["separados", "Separados", "Aguardando conferência, fechamento ou faturamento"],
  ["faturados", "Faturados", "Aguardando envio"],
  ["enviados", "Enviados", "Em transporte"],
  ["retirados", "Retirados", "Retirados pelo distribuidor"],
  ["totalAguardandoAcao", "Aguardando ação", "Fluxo operacional aberto"],
];

function LogisticaDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let controller;
    const load = () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      return api.get("/logistica/dashboard", { signal: request.signal })
        .then((response) => {
          setData(response.data);
          setError("");
        })
        .catch((requestError) => {
          if (requestError.code !== "ERR_CANCELED") {
            setError(requestError.response?.data?.message || "Não foi possível carregar o painel");
          }
        });
    };
    load();
    // O contador de pedidos alterados acompanha edições feitas pelo Comercial.
    const unsubscribe = subscribeOrderUpdates(load, { intervalMs: REFRESH_INTERVALS.logisticaDashboard });
    return () => {
      unsubscribe();
      controller?.abort();
    };
  }, []);

  const alterados = Number(data?.metricas?.pedidosAlterados || 0);
  // Backend anterior não informa o indicador: o bloco não aparece com um zero enganoso.
  const indicadorAlterados = data?.metricas && Object.hasOwn(data.metricas, "pedidosAlterados");

  return (
    <>
      <Navbar />
      <main className={styles.container}>
        <header className={styles.pageHeader}>
          <span>Operação</span>
          <h1>Dashboard de Logística</h1>
          <p>Priorize pedidos que ainda precisam avançar no fluxo operacional.</p>
        </header>

        {error ? (
          <div className={styles.stateBox} role="alert">{error}</div>
        ) : !data ? (
          <div className={styles.loadingGrid} aria-label="Carregando indicadores">
            {metricCards.map(([key]) => <div key={key} />)}
          </div>
        ) : (
          <>
            {indicadorAlterados && <section
              className={styles.changedHighlight}
              data-empty={alterados === 0}
              aria-labelledby="pedidos-alterados-titulo"
            >
              <span className={styles.changedCount} aria-hidden="true">{alterados}</span>
              <div>
                <h2 id="pedidos-alterados-titulo">Pedidos alterados</h2>
                <p>
                  {alterados === 0
                    ? "Nenhuma alteração pendente de revisão pela Logística."
                    : `${alterados} ${alterados === 1 ? "pedido sofreu alterações e precisa" : "pedidos sofreram alterações e precisam"} ser revisado${alterados === 1 ? "" : "s"} pela Logística.`}
                </p>
              </div>
              <Link to="/logistica/pedidos?alterados=true">
                {alterados === 0 ? "Ver pedidos" : "Ver pedidos alterados"}
              </Link>
            </section>}

            <section className={styles.metrics} aria-label="Indicadores de logística">
              {metricCards.map(([key, label, description]) => (
                <article key={key}>
                  <span>{label}</span>
                  <strong>{data.metricas[key]}</strong>
                  <small>{description}</small>
                </article>
              ))}
            </section>

            <section className={styles.queue}>
              <div className={styles.sectionHeader}>
                <div>
                  <span>Fila operacional</span>
                  <h2>Pedidos há mais tempo em aberto</h2>
                </div>
                <Link to="/logistica/pedidos?aguardandoAcao=true">Ver pedidos</Link>
              </div>

              {data.pedidosMaisAntigos.length === 0 ? (
                <p className={styles.empty}>Nenhum pedido aguardando ação.</p>
              ) : (
                <div className={styles.orderList}>
                  {data.pedidosMaisAntigos.map((pedido) => (
                    <div key={pedido._id} className={styles.orderRow}>
                      <div>
                        <strong>{pedido.numeroPedido}</strong>
                        <span>{pedido.nomeFantasiaCliente || pedido.razaoSocialCliente || "Cliente"}</span>
                      </div>
                      <span className={styles.status}>{formatOrderStatus(pedido.status)}</span>
                      <time dateTime={pedido.createdAt}>{formatOrderDate(pedido.createdAt)}</time>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}

export default LogisticaDashboard;
