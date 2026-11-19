import { formatOrderDateTime } from "../../utils/orderLogistics";
import { describeOrderChange } from "../../utils/orderChanges";
import styles from "./OrderDetails.module.css";

// Aviso de alteração feita depois que o pedido entrou na fila da Logística.
// A ciência não valida a separação: apenas registra que a equipe revisou.
function OrderChangeNotice({ detail, canAcknowledge = false, busy = false, onAcknowledge }) {
  const alerta = detail.alertaLogistica;
  if (!detail.alteracaoLogisticaPendente || !alerta) return null;
  const alteracoes = detail.alteracoesNaoConferidas || [];
  const linhas = alteracoes.flatMap(describeOrderChange);
  const visiveis = linhas.slice(0, 8);

  return (
    <section className={styles.changeNotice} aria-labelledby="order-change-title" role="region">
      <div className={styles.changeNoticeHeader}>
        <span aria-hidden="true" className={styles.changeNoticeIcon}>!</span>
        <div>
          <strong id="order-change-title">Pedido alterado — revise antes de continuar</strong>
          <p>
            {alerta.alteracoesPendentes > 1
              ? `${alerta.alteracoesPendentes} alterações não conferidas pela Logística.`
              : "Alteração não conferida pela Logística."}
            {" "}Última em {formatOrderDateTime(alerta.ultimaAlteracaoEm)}
            {alerta.ultimaAlteracaoPor?.usuarioNome ? ` por ${alerta.ultimaAlteracaoPor.usuarioNome}` : ""}.
          </p>
        </div>
      </div>
      {visiveis.length > 0 && (
        <ul className={styles.changeList}>
          {visiveis.map((linha, index) => <li key={`${linha}-${index}`}>{linha}</li>)}
          {linhas.length > visiveis.length && <li>e mais {linhas.length - visiveis.length} alteração(ões)</li>}
        </ul>
      )}
      <p className={styles.changeHint}>
        Confira os itens e quantidades atuais. Marcar como conferida não conclui a separação nem a conferência.
      </p>
      {canAcknowledge && onAcknowledge && (
        <button type="button" className={styles.changeAckButton} disabled={busy} onClick={onAcknowledge}>
          {busy ? "Registrando..." : "Marcar alteração como conferida"}
        </button>
      )}
    </section>
  );
}

export default OrderChangeNotice;
