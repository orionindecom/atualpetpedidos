import { useState } from "react";
import api from "../../api/axios";
import LegalMarkdown from "../../components/LegalMarkdown/LegalMarkdown";
import { apiMessage } from "../../utils/linkToken";
import { TIPOS_DOCUMENTO, data, useCarregar } from "./comum";
import { Estado, Feedback, Reautenticacao } from "./ComumUi";
import styles from "../MinhaConta/Conta.module.css";

const novoRascunhoVazio = { tipo: "termos_uso", versao: "1.0", origem: "minuta", resumoAlteracoes: "" };

function EditorRascunho({ documento, onFechar, onSalvo }) {
  const [campos, setCampos] = useState({ titulo: documento.titulo, versao: documento.versao, resumoAlteracoes: documento.resumoAlteracoes || "", conteudo: documento.conteudo });
  const [visualizar, setVisualizar] = useState(false);
  const [publicacao, setPublicacao] = useState({ senha: "", codigo: "", confirmacao: "", vigenciaEm: "", exigeNovoAceite: true });
  const [feedback, setFeedback] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const publicado = documento.status === "publicado";
  const pendencias = (campos.conteudo.match(/\[\[PENDENTE[^\]]*\]\]/gi) || []).length;

  const salvar = async () => {
    setOcupado(true);
    setFeedback(null);
    try {
      await api.patch(`/admin/privacidade/documentos/${documento._id}`, campos);
      setFeedback({ type: "success", message: "Rascunho salvo." });
      onSalvo();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível salvar.") });
    } finally {
      setOcupado(false);
    }
  };

  const publicar = async (event) => {
    event.preventDefault();
    setOcupado(true);
    setFeedback(null);
    try {
      await api.patch(`/admin/privacidade/documentos/${documento._id}`, campos);
      await api.post(`/admin/privacidade/documentos/${documento._id}/publicar`, {
        senha: publicacao.senha,
        codigo: publicacao.codigo,
        confirmacao: publicacao.confirmacao,
        exigeNovoAceite: publicacao.exigeNovoAceite,
        vigenciaEm: publicacao.vigenciaEm ? new Date(publicacao.vigenciaEm).toISOString() : undefined,
      });
      onSalvo();
      onFechar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível publicar.") });
    } finally {
      setOcupado(false);
    }
  };

  return (
    <section className={`${styles.panel} ${styles.full}`} aria-labelledby="titulo-editor">
      <header>
        <div>
          <h2 id="titulo-editor">{TIPOS_DOCUMENTO[documento.tipo]} — versão {documento.versao}</h2>
          <p>{publicado ? `Publicado em ${data(documento.publicadoEm)}. Documentos publicados não podem ser alterados: crie uma nova versão.` : "Rascunho: edite o texto em Markdown. Publicar gera o hash de integridade e torna a versão imutável."}</p>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.ghostButton} onClick={() => setVisualizar((v) => !v)} aria-pressed={visualizar}>{visualizar ? "Editar texto" : "Pré-visualizar"}</button>
          <button type="button" className={styles.secondaryButton} onClick={onFechar}>Fechar</button>
        </div>
      </header>
      <Feedback valor={feedback} />
      {pendencias > 0 && <p className={styles.feedback} data-type="warning">{pendencias} marcação(ões) [[PENDENTE]] — a publicação fica bloqueada até que todas sejam preenchidas.</p>}
      {publicado && documento.hashConteudo && <p style={{ fontSize: 12, color: "var(--text-muted)", overflowWrap: "anywhere" }}>Hash SHA-256: {documento.hashConteudo}</p>}
      {visualizar || publicado ? (
        <div className={styles.panel} style={{ background: "var(--surface-page)" }}><LegalMarkdown conteudo={campos.conteudo} /></div>
      ) : (
        <div className={styles.form}>
          <div className={styles.formRow}>
            <label>Título<input maxLength={160} value={campos.titulo} onChange={(event) => setCampos((a) => ({ ...a, titulo: event.target.value }))} /></label>
            <label>Versão<input maxLength={20} pattern="\d{1,3}(\.\d{1,3}){0,2}" value={campos.versao} onChange={(event) => setCampos((a) => ({ ...a, versao: event.target.value }))} /></label>
          </div>
          <label>Resumo das alterações (exibido aos usuários)<textarea maxLength={2000} value={campos.resumoAlteracoes} onChange={(event) => setCampos((a) => ({ ...a, resumoAlteracoes: event.target.value }))} /></label>
          <label>Conteúdo (Markdown)<textarea className={styles.editor} value={campos.conteudo} onChange={(event) => setCampos((a) => ({ ...a, conteudo: event.target.value }))} /></label>
          <div className={styles.actions}><button type="button" className={styles.secondaryButton} onClick={salvar} disabled={ocupado}>Salvar rascunho</button></div>
        </div>
      )}
      {!publicado && (
        <form className={styles.form} onSubmit={publicar} style={{ marginTop: 20, paddingTop: 18, borderTop: "1px solid var(--border-default)" }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Publicar versão</h3>
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>Publique somente após validação jurídica. Não há aceite retroativo: cada usuário manifesta concordância no próximo acesso.</p>
          <div className={styles.formRow}>
            <label>Vigência (opcional, padrão: imediata)<input type="datetime-local" value={publicacao.vigenciaEm} onChange={(event) => setPublicacao((a) => ({ ...a, vigenciaEm: event.target.value }))} /></label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 22 }}>
              <input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={publicacao.exigeNovoAceite} onChange={(event) => setPublicacao((a) => ({ ...a, exigeNovoAceite: event.target.checked }))} />
              Exigir novo aceite/ciência dos usuários
            </label>
          </div>
          <Reautenticacao valores={publicacao} onChange={setPublicacao} />
          <label>Digite PUBLICAR para confirmar<input autoComplete="off" required value={publicacao.confirmacao} onChange={(event) => setPublicacao((a) => ({ ...a, confirmacao: event.target.value }))} /></label>
          <div className={styles.actions}><button type="submit" className={styles.primaryButton} disabled={ocupado || publicacao.confirmacao !== "PUBLICAR" || pendencias > 0}>Publicar versão</button></div>
        </form>
      )}
    </section>
  );
}

function DocumentosAdmin() {
  const [estado, recarregar] = useCarregar("/admin/privacidade/documentos");
  const [novo, setNovo] = useState(novoRascunhoVazio);
  const [aberto, setAberto] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [comunicando, setComunicando] = useState(false);

  const abrir = async (id) => {
    try {
      const { data: resposta } = await api.get(`/admin/privacidade/documentos/${id}`);
      setAberto(resposta.documento);
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível abrir.") });
    }
  };

  const criar = async (event) => {
    event.preventDefault();
    setFeedback(null);
    try {
      const { data: resposta } = await api.post("/admin/privacidade/documentos", novo);
      setNovo(novoRascunhoVazio);
      recarregar();
      setAberto(resposta.documento);
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível criar o rascunho.") });
    }
  };

  const excluir = async (id) => {
    try {
      await api.delete(`/admin/privacidade/documentos/${id}`);
      recarregar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível excluir.") });
    }
  };

  const comunicar = async () => {
    setComunicando(true);
    setFeedback(null);
    try {
      const { data: resposta } = await api.post("/admin/privacidade/documentos/comunicar");
      setFeedback({ type: "success", message: `E-mails enviados hoje: ${resposta.enviados}. Já comunicados: ${resposta.jaComunicados}. Restantes: ${resposta.restantes} (continue amanhã se houver).` });
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível comunicar.") });
    } finally {
      setComunicando(false);
    }
  };

  return (
    <div className={styles.grid}>
      {aberto && <EditorRascunho key={aberto._id} documento={aberto} onFechar={() => setAberto(null)} onSalvo={recarregar} />}
      <section className={styles.panel} aria-labelledby="titulo-novo-doc">
        <header><div><h2 id="titulo-novo-doc">Nova versão</h2><p>Crie a partir da minuta do repositório, da versão vigente ou em branco.</p></div></header>
        <Feedback valor={feedback} />
        <form className={styles.form} onSubmit={criar}>
          <div className={styles.formRow}>
            <label>Documento
              <select value={novo.tipo} onChange={(event) => setNovo((a) => ({ ...a, tipo: event.target.value }))}>
                {Object.entries(TIPOS_DOCUMENTO).map(([tipo, rotulo]) => <option key={tipo} value={tipo}>{rotulo}</option>)}
              </select>
            </label>
            <label>Versão<input required pattern="\d{1,3}(\.\d{1,3}){0,2}" maxLength={20} value={novo.versao} onChange={(event) => setNovo((a) => ({ ...a, versao: event.target.value }))} /></label>
          </div>
          <label>Ponto de partida
            <select value={novo.origem} onChange={(event) => setNovo((a) => ({ ...a, origem: event.target.value }))}>
              <option value="minuta">Minuta do repositório (com pendências marcadas)</option>
              <option value="vigente">Cópia da versão vigente</option>
            </select>
          </label>
          <div className={styles.actions}><button type="submit" className={styles.primaryButton}>Criar rascunho</button></div>
        </form>
      </section>
      <section className={styles.panel} aria-labelledby="titulo-comunicar">
        <header><div><h2 id="titulo-comunicar">Comunicar atualização</h2><p>Envia e-mail de serviço aos usuários com manifestação pendente, dentro da franquia diária não crítica. Pode ser repetido em outro dia sem duplicar envios.</p></div></header>
        <button type="button" className={styles.secondaryButton} onClick={comunicar} disabled={comunicando}>{comunicando ? "Enviando..." : "Enviar comunicação"}</button>
      </section>
      <section className={`${styles.panel} ${styles.full}`} aria-labelledby="titulo-historico-docs">
        <header><div><h2 id="titulo-historico-docs">Histórico de documentos</h2><p>Versões publicadas são imutáveis.</p></div></header>
        <Estado estado={estado} vazio={estado.dados?.documentos.length === 0 ? "Nenhum documento ainda." : ""} />
        {estado.dados?.documentos.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Documento</th><th scope="col">Versão</th><th scope="col">Situação</th><th scope="col">Vigência</th><th scope="col">Novo aceite</th><th scope="col">Manifestações</th><th scope="col"><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>
                {estado.dados.documentos.map((doc) => (
                  <tr key={doc._id}>
                    <td>{TIPOS_DOCUMENTO[doc.tipo]}</td>
                    <td>{doc.versao}</td>
                    <td><span className={styles.badge} data-tone={doc.status === "publicado" ? "success" : "neutral"}>{doc.status}</span></td>
                    <td>{doc.vigenciaEm ? data(doc.vigenciaEm) : "—"}</td>
                    <td>{doc.status === "publicado" ? (doc.exigeNovoAceite ? "Sim" : "Não") : "—"}</td>
                    <td>{doc.manifestacoes}</td>
                    <td>
                      <div className={styles.actions}>
                        <button type="button" className={styles.ghostButton} onClick={() => abrir(doc._id)}>{doc.status === "rascunho" ? "Editar" : "Ver"}</button>
                        {doc.status === "rascunho" && <button type="button" className={styles.ghostButton} onClick={() => excluir(doc._id)}>Excluir</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default DocumentosAdmin;
