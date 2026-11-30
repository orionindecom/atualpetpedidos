import { useState } from "react";
import api from "../../api/axios";
import { apiMessage } from "../../utils/linkToken";
import { data, useCarregar } from "./comum";
import { Estado, Feedback, Reautenticacao } from "./ComumUi";
import styles from "../MinhaConta/Conta.module.css";

const STATUS_EMAIL = {
  enviado: ["Enviado", "success"], pendente: ["Pendente", "neutral"], falhou: ["Falhou", "danger"],
  bloqueado_cota: ["Limite atingido", "warning"], desativado: ["E-mail desligado", "neutral"], ignorado_ambiente: ["Ignorado (homologação)", "neutral"],
};

export function EmailsAdmin() {
  const [estado, recarregar] = useCarregar("/admin/privacidade/emails");
  const dados = estado.dados;
  if (!dados) return <Estado estado={estado} />;
  const percentualDia = Math.round((dados.uso.dia / dados.limites.diario) * 100);
  const percentualMes = Math.round((dados.uso.mes / dados.limites.mensal) * 100);
  return (
    <section className={styles.panel} aria-labelledby="titulo-emails">
      <header>
        <div><h2 id="titulo-emails">E-mails transacionais (Resend)</h2><p>Contagem compartilhada entre instâncias, em horário UTC (como a Resend). {dados.limites.reservaCriticaPercentual}% da franquia fica reservada para e-mails de segurança.</p></div>
        <button type="button" className={styles.secondaryButton} onClick={recarregar}>Atualizar</button>
      </header>
      {!dados.habilitado && <p className={styles.feedback} data-type="warning">Envio desligado (EMAIL_ENABLED=false).</p>}
      {dados.habilitado && !dados.configurado && <p className={styles.feedback} data-type="error">Envio ligado, mas RESEND_API_KEY ou EMAIL_FROM não estão configurados.</p>}
      <div className={styles.stats}>
        <div className={styles.stat} data-tone={percentualDia >= dados.limites.alertaPercentual ? "warning" : undefined}><span>Hoje (limite {dados.limites.diario})</span><strong>{dados.uso.dia} · {percentualDia}%</strong></div>
        <div className={styles.stat} data-tone={percentualMes >= dados.limites.alertaPercentual ? "warning" : undefined}><span>Este mês (limite {dados.limites.mensal})</span><strong>{dados.uso.mes} · {percentualMes}%</strong></div>
        {Object.entries(dados.ultimos30Dias).map(([status, total]) => (
          <div key={status} className={styles.stat}><span>{STATUS_EMAIL[status]?.[0] || status} (30 dias)</span><strong>{total}</strong></div>
        ))}
      </div>
      {dados.recentes.length === 0 ? <p className={styles.empty}>Nenhum envio registrado.</p> : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Data</th><th scope="col">Tipo</th><th scope="col">Destinatário</th><th scope="col">Situação</th><th scope="col">Tentativas</th><th scope="col">Erro</th></tr></thead>
            <tbody>
              {dados.recentes.map((item) => (
                <tr key={item._id}>
                  <td>{data(item.criadoEm)}</td>
                  <td>{item.tipo}{item.prioridade === "critica" && <span className={styles.badge} data-tone="info" style={{ marginLeft: 6 }}>crítico</span>}</td>
                  <td>{item.destinatarioMascarado}</td>
                  <td><span className={styles.badge} data-tone={STATUS_EMAIL[item.status]?.[1]}>{STATUS_EMAIL[item.status]?.[0] || item.status}</span></td>
                  <td>{item.tentativas}</td>
                  <td>{item.erroCodigo || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function AuditoriaAdmin() {
  const [filtros, setFiltros] = useState({ categoria: "admin", pagina: 1 });
  const [estado] = useCarregar(`/admin/privacidade/eventos?${new URLSearchParams(filtros).toString()}`);
  const [consentimentos] = useCarregar("/admin/privacidade/consentimentos");
  const dados = estado.dados;
  return (
    <div className={styles.grid}>
      <section className={`${styles.panel} ${styles.full}`} aria-labelledby="titulo-auditoria">
        <header><div><h2 id="titulo-auditoria">Eventos de auditoria</h2><p>Registros imutáveis, descartados automaticamente após cerca de 13 meses.</p></div></header>
        <div className={styles.filters}>
          <label>Categoria
            <select value={filtros.categoria} onChange={(event) => setFiltros({ categoria: event.target.value, pagina: 1 })}>
              <option value="admin">Ações administrativas</option>
              <option value="sistema">Sistema (e-mails, limites)</option>
              <option value="conta">Contas (segurança)</option>
            </select>
          </label>
        </div>
        <Estado estado={estado} vazio={dados && dados.eventos.length === 0 ? "Nenhum evento." : ""} />
        {dados?.eventos.length > 0 && (
          <>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th scope="col">Data</th><th scope="col">Evento</th><th scope="col">Autor</th><th scope="col">Usuário afetado</th><th scope="col">Detalhes</th></tr></thead>
                <tbody>
                  {dados.eventos.map((evento) => (
                    <tr key={evento._id}>
                      <td>{data(evento.em)}</td>
                      <td>{evento.tipo}</td>
                      <td>{evento.atorId || "—"}</td>
                      <td>{evento.usuarioId || "—"}</td>
                      <td><code style={{ fontSize: 12, overflowWrap: "anywhere" }}>{evento.detalhes ? JSON.stringify(evento.detalhes) : "—"}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={styles.pager}>
              <span>{dados.total} evento(s)</span>
              <div className={styles.actions}>
                <button type="button" className={styles.ghostButton} disabled={filtros.pagina <= 1} onClick={() => setFiltros((a) => ({ ...a, pagina: a.pagina - 1 }))}>Anterior</button>
                <button type="button" className={styles.ghostButton} disabled={filtros.pagina * dados.limite >= dados.total} onClick={() => setFiltros((a) => ({ ...a, pagina: a.pagina + 1 }))}>Próxima</button>
              </div>
            </div>
          </>
        )}
      </section>
      <section className={`${styles.panel} ${styles.full}`} aria-labelledby="titulo-consentimentos">
        <header><div><h2 id="titulo-consentimentos">Consentimentos opcionais</h2><p>Situação atual por finalidade (último registro de cada usuário).</p></div></header>
        <Estado estado={consentimentos} vazio={consentimentos.dados && consentimentos.dados.situacaoAtual.length === 0 ? "Nenhum consentimento registrado." : ""} />
        {consentimentos.dados?.situacaoAtual.length > 0 && (
          <ul className={styles.list}>
            {consentimentos.dados.situacaoAtual.map((item) => (
              <li key={`${item.finalidade}-${item.concedido}`}><div><strong>{item.finalidade}</strong><small>{item.concedido ? "Concedido" : "Recusado/revogado"}</small></div><strong>{item.total}</strong></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function FormularioConfiguracao({ inicial, perfis, onSalvo }) {
  const [form, setForm] = useState(inicial);
  const [reauth, setReauth] = useState({ senha: "", codigo: "" });
  const [feedback, setFeedback] = useState(null);

  const alternarPerfil = (perfil) => setForm((a) => ({
    ...a,
    perfisExigidos: a.perfisExigidos.includes(perfil) ? a.perfisExigidos.filter((p) => p !== perfil) : [...a.perfisExigidos, perfil],
  }));

  const salvar = async (event) => {
    event.preventDefault();
    setFeedback(null);
    try {
      await api.put("/admin/privacidade/configuracao", { ...form, ...reauth });
      setReauth({ senha: "", codigo: "" });
      setFeedback({ type: "success", message: "Configuração salva. Pode levar até 30 segundos para valer em todas as instâncias." });
      onSalvo();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível salvar.") });
    }
  };

  return (
    <form className={styles.form} onSubmit={salvar}>
      <Feedback valor={feedback} />
      <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={form.aceiteObrigatorio} onChange={(event) => setForm((a) => ({ ...a, aceiteObrigatorio: event.target.checked }))} />
        Exigir aceite das versões vigentes
      </label>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={{ fontSize: 12, fontWeight: 800, marginBottom: 8 }}>Perfis exigidos</legend>
        <div className={styles.actions}>
          {perfis.map((perfil) => (
            <label key={perfil} style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
              <input type="checkbox" style={{ width: 16, minHeight: 16 }} checked={form.perfisExigidos.includes(perfil)} onChange={() => alternarPerfil(perfil)} />
              {perfil}
            </label>
          ))}
        </div>
      </fieldset>
      <Reautenticacao valores={reauth} onChange={setReauth} />
      <div className={styles.actions}><button type="submit" className={styles.primaryButton}>Salvar configuração</button></div>
    </form>
  );
}

export function ConfiguracaoAdmin() {
  const [estado, recarregar] = useCarregar("/admin/privacidade/configuracao");
  if (!estado.dados) return <Estado estado={estado} />;
  const { configuracao, efetivo, perfis } = estado.dados;
  const documentos = Object.values(estado.dados.documentosExigidos || {});
  const inicial = { aceiteObrigatorio: Boolean(configuracao.aceiteObrigatorio), perfisExigidos: configuracao.perfisExigidos };

  return (
    <section className={styles.panel} aria-labelledby="titulo-config">
      <header><div><h2 id="titulo-config">Aceite obrigatório</h2><p>Quando ativo, usuários dos perfis selecionados só usam a Central após aceitar os Termos de Uso e declarar ciência da Política de Privacidade vigentes. A verificação ocorre no backend, inclusive para sessões já abertas.</p></div></header>
      <p className={styles.feedback} data-type={efetivo ? "warning" : "info"}>
        Situação efetiva: <strong>{efetivo ? "bloqueio ativo" : "bloqueio desativado"}</strong>.
        {" "}Documentos exigidos publicados: {documentos.length ? documentos.map((d) => `${d.vigente.titulo} v${d.vigente.versao}`).join(", ") : "nenhum"}.
        {" "}Em emergência, a variável ACEITE_OBRIGATORIO_DESATIVADO=true desliga o bloqueio sem alterar o banco.
      </p>
      <FormularioConfiguracao key={JSON.stringify(inicial)} inicial={inicial} perfis={perfis} onSalvo={recarregar} />
    </section>
  );
}
