import { useEffect, useState } from "react";
import api from "../../api/axios";
import { apiMessage } from "../../utils/linkToken";
import { STATUS_SOLICITACAO, data, useCarregar } from "./comum";
import { Estado, Feedback, Reautenticacao } from "./ComumUi";
import styles from "../MinhaConta/Conta.module.css";

function Encerramento({ solicitacao, onConcluido }) {
  const [previa, setPrevia] = useState(null);
  const [campos, setCampos] = useState({ senha: "", codigo: "", confirmacao: "" });
  const [feedback, setFeedback] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api.get(`/admin/privacidade/solicitacoes/${solicitacao._id}/encerramento/previa`)
      .then(({ data: resposta }) => setPrevia(resposta.previa))
      .catch((error) => setFeedback({ type: "error", message: apiMessage(error, "Não foi possível avaliar o encerramento.") }));
  }, [solicitacao._id]);

  const executar = async (event) => {
    event.preventDefault();
    setOcupado(true);
    setFeedback(null);
    try {
      await api.post(`/admin/privacidade/solicitacoes/${solicitacao._id}/encerramento`, campos);
      onConcluido();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível encerrar a conta.") });
    } finally {
      setOcupado(false);
    }
  };

  if (solicitacao.encerramentoContaExecutadoEm) return <p className={styles.feedback} data-type="info">Encerramento executado em {data(solicitacao.encerramentoContaExecutadoEm)}.</p>;

  return (
    <div className={styles.form} style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid var(--border-default)" }}>
      <h3 style={{ margin: 0, fontSize: 15 }}>Análise do encerramento</h3>
      <Feedback valor={feedback} />
      {!previa && !feedback && <div className={styles.skeleton}><span /><span /></div>}
      {previa && (
        <>
          <dl className={styles.dl}>
            <dt>Perfil</dt><dd>{previa.tipo}</dd>
            <dt>Pedidos (total / em andamento)</dt><dd>{previa.pedidosTotal} / {previa.pedidosAbertos}</dd>
            <dt>Clientes na carteira</dt><dd>{previa.carteira}</dd>
            <dt>Cadastros no Natal 2026</dt><dd>{previa.participacoesNatal}</dd>
          </dl>
          {previa.bloqueios.length > 0 && <p className={styles.feedback} data-type="error">{previa.bloqueios.join(" ")}</p>}
          <p style={{ margin: 0, fontSize: 13 }}><strong>Será conservado:</strong></p>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{previa.retencao.map((item) => <li key={item}>{item}</li>)}</ul>
          {previa.bloqueios.length === 0 && (
            <form className={styles.form} onSubmit={executar}>
              <p className={styles.feedback} data-type="warning">A operação desativa o acesso e anonimiza os dados pessoais elegíveis. Não pode ser desfeita.</p>
              <Reautenticacao valores={campos} onChange={setCampos} />
              <label>Digite ENCERRAR CONTA para confirmar<input autoComplete="off" required value={campos.confirmacao} onChange={(event) => setCampos((a) => ({ ...a, confirmacao: event.target.value }))} /></label>
              <div className={styles.actions}><button type="submit" className={styles.dangerButton} disabled={ocupado || campos.confirmacao !== "ENCERRAR CONTA"}>Executar encerramento</button></div>
            </form>
          )}
        </>
      )}
    </div>
  );
}

function Detalhe({ id, onFechar, onAlterado }) {
  const [estado, recarregar] = useCarregar(`/admin/privacidade/solicitacoes/${id}`);
  const [form, setForm] = useState({ status: "", nota: "", resposta: "", notificarTitular: false });
  const [feedback, setFeedback] = useState(null);
  const solicitacao = estado.dados?.solicitacao;
  const categorias = estado.dados?.categorias || {};

  const salvar = async (event) => {
    event.preventDefault();
    setFeedback(null);
    try {
      await api.patch(`/admin/privacidade/solicitacoes/${id}`, {
        ...(form.status ? { status: form.status } : {}),
        nota: form.nota,
        ...(form.resposta ? { resposta: form.resposta } : {}),
        notificarTitular: form.notificarTitular,
      });
      setForm({ status: "", nota: "", resposta: "", notificarTitular: false });
      setFeedback({ type: "success", message: "Solicitação atualizada." });
      recarregar();
      onAlterado();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível atualizar.") });
    }
  };

  return (
    <section className={`${styles.panel} ${styles.full}`} aria-labelledby="titulo-detalhe">
      <header>
        <div><h2 id="titulo-detalhe">{solicitacao ? `Protocolo ${solicitacao.protocolo}` : "Solicitação"}</h2><p>{solicitacao ? categorias[solicitacao.categoria]?.rotulo : ""}</p></div>
        <button type="button" className={styles.secondaryButton} onClick={onFechar}>Fechar</button>
      </header>
      <Estado estado={estado} />
      <Feedback valor={feedback} />
      {solicitacao && (
        <div className={styles.grid}>
          <div>
            <dl className={styles.dl}>
              <dt>Situação</dt><dd><span className={styles.badge} data-tone={STATUS_SOLICITACAO[solicitacao.status]?.[1]}>{STATUS_SOLICITACAO[solicitacao.status]?.[0]}</span></dd>
              <dt>Titular</dt><dd>{solicitacao.solicitante.nome} · {solicitacao.solicitante.email}</dd>
              <dt>Relação</dt><dd>{solicitacao.solicitante.relacao}</dd>
              <dt>Identificação</dt><dd>{solicitacao.identidadeVerificada === "sessao_autenticada" ? "Conta autenticada" : solicitacao.identidadeVerificada === "email_confirmado" ? "E-mail confirmado" : "Pendente"}</dd>
              <dt>Aberta em</dt><dd>{data(solicitacao.abertaEm)}</dd>
              <dt>Prazo ({solicitacao.prazoTipo})</dt><dd>{data(solicitacao.prazoEm)}</dd>
              <dt>Descrição</dt><dd style={{ whiteSpace: "pre-wrap" }}>{solicitacao.descricao}</dd>
              {solicitacao.resposta && <><dt>Resposta</dt><dd style={{ whiteSpace: "pre-wrap" }}>{solicitacao.resposta}</dd></>}
            </dl>
            {solicitacao.categoria === "encerramento_conta" && solicitacao.usuarioId && (
              <Encerramento solicitacao={solicitacao} onConcluido={() => { recarregar(); onAlterado(); }} />
            )}
          </div>
          <div>
            <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>Histórico</h3>
            <ul className={styles.timeline}>
              {[...solicitacao.historico].reverse().map((item, indice) => (
                <li key={`${item.em}-${indice}`}>
                  <strong>{item.acao}</strong> {item.statusNovo && `→ ${STATUS_SOLICITACAO[item.statusNovo]?.[0] || item.statusNovo}`}
                  <br /><small>{data(item.em)} · {item.autorTipo}{item.visivelTitular ? " · visível ao titular" : ""}</small>
                  {item.nota && <div style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{item.nota}</div>}
                </li>
              ))}
            </ul>
            {!["concluida", "indeferida", "cancelada", "aguardando_confirmacao"].includes(solicitacao.status) && (
              <form className={styles.form} onSubmit={salvar} style={{ marginTop: 16 }}>
                <label>Nova situação
                  <select value={form.status} onChange={(event) => setForm((a) => ({ ...a, status: event.target.value }))}>
                    <option value="">Manter</option>
                    {["em_analise", "aguardando_titular", "concluida", "indeferida"].map((status) => <option key={status} value={status}>{STATUS_SOLICITACAO[status][0]}</option>)}
                  </select>
                </label>
                <label>Anotação interna / mensagem<textarea maxLength={4000} value={form.nota} onChange={(event) => setForm((a) => ({ ...a, nota: event.target.value }))} /></label>
                <label>Resposta ao titular (obrigatória para concluir ou indeferir)<textarea maxLength={8000} value={form.resposta} onChange={(event) => setForm((a) => ({ ...a, resposta: event.target.value }))} /><small>Não inclua dados sensíveis: a resposta final é enviada por e-mail.</small></label>
                <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={form.notificarTitular} onChange={(event) => setForm((a) => ({ ...a, notificarTitular: event.target.checked }))} />
                  Notificar o titular por e-mail
                </label>
                <div className={styles.actions}><button type="submit" className={styles.primaryButton}>Salvar</button></div>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function SolicitacoesAdmin() {
  const [filtros, setFiltros] = useState({ status: "abertas", categoria: "", vencidas: "", protocolo: "", pagina: 1 });
  const consulta = new URLSearchParams(Object.entries(filtros).filter(([, valor]) => valor)).toString();
  const [estado, recarregar] = useCarregar(`/admin/privacidade/solicitacoes?${consulta}`);
  const [aberta, setAberta] = useState(null);
  const dados = estado.dados;

  return (
    <div className={styles.grid}>
      {aberta && <Detalhe key={aberta} id={aberta} onFechar={() => setAberta(null)} onAlterado={recarregar} />}
      <section className={`${styles.panel} ${styles.full}`} aria-labelledby="titulo-solicitacoes-admin">
        <header><div><h2 id="titulo-solicitacoes-admin">Solicitações dos titulares</h2><p>Ordenadas pelo prazo. Confirmação e acesso completo: 15 dias (LGPD, art. 19). Demais: prazo interno configurável.</p></div></header>
        <div className={styles.filters}>
          <label>Situação
            <select value={filtros.status} onChange={(event) => setFiltros((a) => ({ ...a, status: event.target.value, pagina: 1 }))}>
              <option value="abertas">Em aberto</option>
              <option value="">Todas (confirmadas)</option>
              {Object.entries(STATUS_SOLICITACAO).map(([valor, [rotulo]]) => <option key={valor} value={valor}>{rotulo}</option>)}
            </select>
          </label>
          <label>Categoria
            <select value={filtros.categoria} onChange={(event) => setFiltros((a) => ({ ...a, categoria: event.target.value, pagina: 1 }))}>
              <option value="">Todas</option>
              {Object.entries(dados?.categorias || {}).map(([valor, meta]) => <option key={valor} value={valor}>{meta.rotulo}</option>)}
            </select>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input type="checkbox" checked={filtros.vencidas === "true"} onChange={(event) => setFiltros((a) => ({ ...a, vencidas: event.target.checked ? "true" : "", pagina: 1 }))} />
            Só vencidas
          </label>
          <label>Protocolo<input maxLength={30} value={filtros.protocolo} onChange={(event) => setFiltros((a) => ({ ...a, protocolo: event.target.value, pagina: 1 }))} /></label>
        </div>
        <Estado estado={estado} vazio={dados && dados.solicitacoes.length === 0 ? "Nenhuma solicitação neste filtro." : ""} />
        {dados?.solicitacoes.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Protocolo</th><th scope="col">Categoria</th><th scope="col">Titular</th><th scope="col">Situação</th><th scope="col">Prazo</th><th scope="col"><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>
                {dados.solicitacoes.map((item) => {
                  const vencida = item.prazoEm && new Date(item.prazoEm) < new Date() && !["concluida", "indeferida", "cancelada"].includes(item.status);
                  return (
                    <tr key={item._id}>
                      <td>{item.protocolo}</td>
                      <td>{dados.categorias[item.categoria]?.rotulo}</td>
                      <td>{item.solicitante?.nome}<br /><small>{item.origem === "canal_publico" ? "Canal público" : "Conta"}</small></td>
                      <td><span className={styles.badge} data-tone={STATUS_SOLICITACAO[item.status]?.[1]}>{STATUS_SOLICITACAO[item.status]?.[0]}</span></td>
                      <td>{data(item.prazoEm)} {vencida && <span className={styles.badge} data-tone="danger">Vencida</span>}</td>
                      <td><button type="button" className={styles.ghostButton} onClick={() => setAberta(item._id)}>Abrir</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default SolicitacoesAdmin;
