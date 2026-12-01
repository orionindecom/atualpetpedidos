import { useState } from "react";
import api from "../../api/axios";
import { apiMessage } from "../../utils/linkToken";
import { useCarregar } from "./comum";
import { Estado, Feedback, Reautenticacao } from "./ComumUi";
import styles from "../MinhaConta/Conta.module.css";

function Categoria({ categoria, execucaoHabilitada, onAtualizar }) {
  const [form, setForm] = useState({
    prazoDias: categoria.prazoDias ?? "",
    validadoJuridicamente: categoria.validadoJuridicamente,
    observacao: categoria.observacaoEmpresa,
    senha: "",
    codigo: "",
    confirmacao: "",
  });
  const [feedback, setFeedback] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const executar = async (acao) => {
    setOcupado(true);
    setFeedback(null);
    try {
      await acao();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível concluir.") });
    } finally {
      setOcupado(false);
    }
  };

  const salvar = (event) => {
    event.preventDefault();
    executar(async () => {
      await api.put(`/admin/privacidade/retencao/${categoria.id}`, {
        prazoDias: form.prazoDias === "" ? null : Number(form.prazoDias),
        validadoJuridicamente: form.validadoJuridicamente,
        observacao: form.observacao,
        senha: form.senha,
        codigo: form.codigo,
      });
      setForm((atual) => ({ ...atual, senha: "", codigo: "" }));
      setFeedback({ type: "success", message: "Prazo salvo e registrado na auditoria." });
      onAtualizar();
    });
  };

  const simular = () => executar(async () => {
    const { data } = await api.post(`/admin/privacidade/retencao/${categoria.id}/simular`);
    setFeedback({ type: "info", message: `Simulação: ${data.elegiveis} registro(s) elegível(is); ${data.bloqueados} com bloqueio. Nada foi alterado.` });
  });

  const descartar = () => executar(async () => {
    const { data } = await api.post(`/admin/privacidade/retencao/${categoria.id}/executar`, { confirmacao: form.confirmacao, senha: form.senha, codigo: form.codigo });
    setFeedback({ type: "success", message: `${data.processados} registro(s) processado(s); restantes: ${data.restantes}.` });
    onAtualizar();
  });

  return (
    <section className={styles.panel} aria-labelledby={`ret-${categoria.id}`}>
      <header>
        <div>
          <h2 id={`ret-${categoria.id}`}>{categoria.descricao}</h2>
          <p>Ação: <strong>{categoria.acao}</strong> · contagem a partir da {categoria.referenciaData}</p>
        </div>
        <span className={styles.badge} data-tone={categoria.prazoDias === null ? "neutral" : categoria.validadoJuridicamente ? "success" : "warning"}>
          {categoria.prazoDias === null ? "Prazo não definido" : categoria.validadoJuridicamente ? `${categoria.prazoDias} dias · validado` : `${categoria.prazoDias} dias · sem validação`}
        </span>
      </header>
      <dl className={styles.dl}>
        <dt>Dados</dt><dd>{categoria.dados}</dd>
        <dt>Fundamento da conservação</dt><dd>{categoria.fundamento}</dd>
        {categoria.observacao && <><dt>Observação</dt><dd>{categoria.observacao}</dd></>}
        <dt>Elegíveis agora</dt><dd>{categoria.elegiveis === null ? "—" : categoria.elegiveis} {categoria.bloqueados ? `(${categoria.bloqueados} com bloqueio)` : ""}</dd>
      </dl>
      <Feedback valor={feedback} />
      <form className={styles.form} onSubmit={salvar} style={{ marginTop: 14 }}>
        <div className={styles.formRow}>
          <label>Prazo em dias (definido pela empresa)
            <input type="number" min={1} max={36500} value={form.prazoDias} onChange={(event) => setForm((a) => ({ ...a, prazoDias: event.target.value }))} placeholder="Não definido" />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 22 }}>
            <input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={form.validadoJuridicamente} onChange={(event) => setForm((a) => ({ ...a, validadoJuridicamente: event.target.checked }))} />
            Prazo validado pelo jurídico
          </label>
        </div>
        <label>Fundamento informado pela empresa<textarea maxLength={500} value={form.observacao} onChange={(event) => setForm((a) => ({ ...a, observacao: event.target.value }))} /></label>
        <Reautenticacao valores={form} onChange={(valor) => setForm((a) => ({ ...a, ...valor }))} />
        <div className={styles.actions}>
          <button type="submit" className={styles.secondaryButton} disabled={ocupado}>Salvar prazo</button>
          <button type="button" className={styles.ghostButton} onClick={simular} disabled={ocupado || categoria.prazoDias === null}>Simular (dry-run)</button>
        </div>
        {execucaoHabilitada && categoria.validadoJuridicamente && (
          <div className={styles.form} style={{ borderTop: "1px solid var(--border-default)", paddingTop: 12 }}>
            <p className={styles.feedback} data-type="warning">A execução {categoria.acao === "eliminar" ? "elimina" : "anonimiza"} registros de forma irreversível, em lotes de até 200.</p>
            <label>Digite DESCARTAR para confirmar<input autoComplete="off" value={form.confirmacao} onChange={(event) => setForm((a) => ({ ...a, confirmacao: event.target.value }))} /></label>
            <div className={styles.actions}>
              <button type="button" className={styles.dangerButton} onClick={descartar} disabled={ocupado || form.confirmacao !== "DESCARTAR" || !form.senha}>Executar descarte</button>
            </div>
          </div>
        )}
      </form>
    </section>
  );
}

function RetencaoAdmin() {
  const [estado, recarregar] = useCarregar("/admin/privacidade/retencao");
  const dados = estado.dados;
  if (!dados) return <Estado estado={estado} />;
  return (
    <div className={styles.grid}>
      <p className={`${styles.feedback} ${styles.full}`} data-type={dados.execucaoHabilitada ? "warning" : "info"}>
        {dados.execucaoHabilitada
          ? "Execução real habilitada neste ambiente. Só categorias com prazo validado juridicamente podem ser executadas."
          : "Execução real desabilitada neste ambiente (RETENCAO_EXECUCAO_HABILITADA). Apenas simulações estão disponíveis."}
        {" "}Os prazos não vêm preenchidos: a empresa define cada um com o jurídico.
      </p>
      <section className={`${styles.panel} ${styles.full}`}>
        <header><div><h2>Descarte automático já ativo</h2><p>Coleções com expiração automática (TTL) no banco.</p></div></header>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Dados</th><th scope="col">Prazo</th><th scope="col">Fundamento</th></tr></thead>
            <tbody>{dados.automaticas.map((item) => <tr key={item.id}><td>{item.descricao}</td><td>{item.prazo}</td><td>{item.fundamento}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
      {dados.categorias.map((categoria) => (
        <Categoria key={`${categoria.id}-${categoria.prazoDias}-${categoria.validadoJuridicamente}`} categoria={categoria} execucaoHabilitada={dados.execucaoHabilitada} onAtualizar={recarregar} />
      ))}
    </div>
  );
}

export default RetencaoAdmin;
