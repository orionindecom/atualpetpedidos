import styles from "../MinhaConta/Conta.module.css";

export function Estado({ estado, vazio }) {
  if (estado.carregando && !estado.dados) return <div className={styles.skeleton} aria-busy="true" aria-label="Carregando"><span /><span /><span /></div>;
  if (estado.erro) return <p className={styles.feedback} data-type="error" role="alert">{estado.erro}</p>;
  if (vazio) return <p className={styles.empty}>{vazio}</p>;
  return null;
}

export function Feedback({ valor }) {
  if (!valor) return null;
  return <p className={styles.feedback} data-type={valor.type} role={valor.type === "error" ? "alert" : "status"}>{valor.message}</p>;
}

// Campos de reautenticação usados nas operações críticas.
export function Reautenticacao({ valores, onChange }) {
  return (
    <div className={styles.formRow}>
      <label>Sua senha<input type="password" autoComplete="current-password" required value={valores.senha} onChange={(event) => onChange({ ...valores, senha: event.target.value })} /></label>
      <label>Código 2FA (se ativo)<input inputMode="numeric" autoComplete="one-time-code" maxLength={11} value={valores.codigo} onChange={(event) => onChange({ ...valores, codigo: event.target.value })} /></label>
    </div>
  );
}
