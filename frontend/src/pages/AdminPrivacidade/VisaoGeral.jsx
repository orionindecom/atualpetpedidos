import { TIPOS_DOCUMENTO, dataCurta, useCarregar } from "./comum";
import { Estado } from "./ComumUi";
import styles from "../MinhaConta/Conta.module.css";

function VisaoGeral({ irPara }) {
  const [estado] = useCarregar("/admin/privacidade/resumo");
  const resumo = estado.dados;
  if (!resumo) return <Estado estado={estado} />;
  const { aceites, solicitacoes, configuracao, emails, documentos } = resumo;
  const abertas = ["aberta", "em_analise", "aguardando_titular"].reduce((total, chave) => total + (solicitacoes.porStatus[chave] || 0), 0);
  const usoDia = emails.limites ? Math.round((emails.uso.dia / emails.limites.diario) * 100) : 0;

  return (
    <>
      {!configuracao.aceiteObrigatorio && (
        <p className={styles.feedback} data-type="info">
          Aceite obrigatório <strong>desativado</strong>. Publique os documentos validados e ative em <button type="button" className={styles.ghostButton} onClick={() => irPara("configuracao")}>Configuração</button>.
        </p>
      )}
      {!emails.habilitado && <p className={styles.feedback} data-type="warning">E-mails transacionais desligados (EMAIL_ENABLED=false). Recuperação de senha e avisos não são enviados.</p>}
      <div className={styles.stats}>
        <div className={styles.stat}><span>Usuários ativos (perfis exigidos)</span><strong>{aceites.usuariosAtivos}</strong></div>
        <div className={styles.stat}><span>Aceites em dia</span><strong>{aceites.emDia ?? "—"}</strong></div>
        <div className={styles.stat} data-tone="warning"><span>Pendentes</span><strong>{aceites.pendentes ?? "—"}</strong></div>
        <div className={styles.stat}><span>Versão desatualizada</span><strong>{aceites.desatualizados ?? "—"}</strong></div>
        <div className={styles.stat}><span>Solicitações em aberto</span><strong>{abertas}</strong></div>
        <div className={styles.stat} data-tone={solicitacoes.vencidas ? "danger" : undefined}><span>Prazos vencidos</span><strong>{solicitacoes.vencidas}</strong></div>
        <div className={styles.stat}><span>Encerramentos em análise</span><strong>{solicitacoes.encerramentosEmAberto}</strong></div>
        <div className={styles.stat} data-tone={usoDia >= 80 ? "warning" : undefined}><span>E-mails hoje / mês</span><strong>{emails.uso.dia} / {emails.uso.mes}</strong></div>
      </div>
      <div className={styles.grid}>
        <section className={styles.panel}>
          <header><div><h2>Documentos</h2><p>Rascunhos e versões publicadas.</p></div><button type="button" className={styles.secondaryButton} onClick={() => irPara("documentos")}>Gerenciar</button></header>
          {documentos.length === 0 ? <p className={styles.empty}>Nenhum documento criado. Comece pelas minutas em Documentos.</p> : (
            <ul className={styles.list}>
              {documentos.slice(0, 8).map((doc) => (
                <li key={doc._id}>
                  <div><strong>{TIPOS_DOCUMENTO[doc.tipo]} v{doc.versao}</strong><small>{doc.status === "publicado" ? `Vigente desde ${dataCurta(doc.vigenciaEm)}` : "Rascunho"}</small></div>
                  <span className={styles.badge} data-tone={doc.status === "publicado" ? "success" : "neutral"}>{doc.status}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={styles.panel}>
          <header><div><h2>Atividade administrativa recente</h2><p>Últimos eventos de administração e sistema.</p></div><button type="button" className={styles.secondaryButton} onClick={() => irPara("auditoria")}>Ver auditoria</button></header>
          {resumo.eventosRecentes.length === 0 ? <p className={styles.empty}>Sem eventos.</p> : (
            <ul className={styles.list}>
              {resumo.eventosRecentes.map((evento) => <li key={evento._id}><div><strong>{evento.tipo}</strong><small>{new Date(evento.em).toLocaleString("pt-BR")}</small></div></li>)}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

export default VisaoGeral;
