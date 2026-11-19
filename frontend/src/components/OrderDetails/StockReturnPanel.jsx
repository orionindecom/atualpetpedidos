import { formatOrderDateTime } from "../../utils/orderLogistics";
import styles from "./OrderDetails.module.css";

// Devoluções ao estoque de itens removidos depois de separados. Ficam pendentes
// até a Logística confirmar a devolução física; a conferência e o faturamento
// aguardam essa confirmação.
function StockReturnPanel({ detail, canConfirm = false, busyId = "", onConfirm }) {
  const pendentes = (detail.devolucoesEstoque || []).filter((devolucao) => devolucao.status === "pendente");
  if (pendentes.length === 0) return null;

  return (
    <section className={styles.changeNotice} aria-labelledby="stock-return-title" role="region" data-variant="return">
      <div className={styles.changeNoticeHeader}>
        <span aria-hidden="true" className={styles.changeNoticeIcon}>↩</span>
        <div>
          <strong id="stock-return-title">Devolução ao estoque pendente</strong>
          <p>Produtos removidos do pedido depois de separados. Confirme somente após devolver as unidades.</p>
        </div>
      </div>
      <ul className={styles.returnList}>
        {pendentes.map((devolucao) => (
          <li key={devolucao._id}>
            <div>
              <strong>{devolucao.quantidade} un. — {devolucao.nomeProduto}</strong>
              <span>Removido em {formatOrderDateTime(devolucao.criadaEm)}{devolucao.criadaPor?.usuarioNome ? ` por ${devolucao.criadaPor.usuarioNome}` : ""}</span>
            </div>
            {canConfirm && onConfirm && (
              <button
                type="button"
                className={styles.changeAckButton}
                disabled={Boolean(busyId)}
                onClick={() => onConfirm(devolucao)}
              >
                {busyId === String(devolucao._id) ? "Registrando..." : "Confirmar devolução"}
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className={styles.changeHint}>A conferência e o faturamento ficam bloqueados até a confirmação.</p>
    </section>
  );
}

export default StockReturnPanel;
