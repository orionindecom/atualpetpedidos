import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../api/axios";
import { PrivacyPreferencesPanel } from "../../components/PrivacyNotice/PrivacyNotice";
import { apiMessage } from "../../utils/linkToken";
import styles from "./Conta.module.css";

const CATEGORIAS = [
  ["confirmacao_tratamento", "Declaração completa de confirmação de tratamento (até 15 dias)"],
  ["acesso", "Declaração completa de acesso aos dados (até 15 dias)"],
  ["correcao", "Correção de dados"],
  ["anonimizacao_bloqueio_eliminacao", "Anonimização, bloqueio ou eliminação de dados desnecessários"],
  ["eliminacao", "Eliminação de dados tratados com consentimento"],
  ["portabilidade", "Portabilidade"],
  ["informacao_compartilhamento", "Com quem meus dados são compartilhados"],
  ["revogacao_consentimento", "Revogação de consentimento"],
  ["oposicao", "Oposição a um tratamento"],
  ["revisao_decisao_automatizada", "Revisão de decisão automatizada"],
  ["outro", "Outra solicitação"],
];
const ROTULO_CATEGORIA = Object.fromEntries([...CATEGORIAS, ["encerramento_conta", "Encerramento de conta"]]);
const STATUS = {
  aberta: ["Aberta", "info"], em_analise: ["Em análise", "info"], aguardando_titular: ["Aguardando você", "warning"],
  concluida: ["Concluída", "success"], indeferida: ["Indeferida", "danger"], cancelada: ["Cancelada", "neutral"],
};
const DOCUMENTOS = {
  termos_uso: ["Termos de Uso", "/termos-de-uso"],
  politica_privacidade: ["Política de Privacidade", "/politica-de-privacidade"],
};
const data = (valor) => (valor ? new Date(valor).toLocaleString("pt-BR") : "—");

function Solicitacoes() {
  const [estado, setEstado] = useState({ carregando: true, lista: [] });
  const [form, setForm] = useState({ categoria: "acesso", descricao: "" });
  const [feedback, setFeedback] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(() => api.get("/conta/privacidade/solicitacoes")
    .then(({ data: resposta }) => setEstado({ carregando: false, lista: resposta.solicitacoes }))
    .catch(() => setEstado({ carregando: false, lista: [] })), []);
  useEffect(() => { carregar(); }, [carregar]);

  const enviar = async (event) => {
    event.preventDefault();
    setEnviando(true);
    setFeedback(null);
    try {
      const { data: resposta } = await api.post("/conta/privacidade/solicitacoes", form);
      setFeedback({ type: "success", message: `Solicitação registrada. Protocolo ${resposta.protocolo}. Previsão de resposta: ${data(resposta.prazoEm)}.` });
      setForm({ categoria: "acesso", descricao: "" });
      carregar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível registrar.") });
    } finally {
      setEnviando(false);
    }
  };

  const cancelar = async (id) => {
    try {
      await api.post(`/conta/privacidade/solicitacoes/${id}/cancelar`);
      carregar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível cancelar.") });
    }
  };

  return (
    <section className={`${styles.panel} ${styles.full}`} aria-labelledby="titulo-solicitacoes">
      <header><div><h2 id="titulo-solicitacoes">Meus direitos (LGPD)</h2><p>Peça correção, eliminação, informações sobre compartilhamento e outros direitos. Cada pedido recebe um protocolo.</p></div></header>
      {feedback && <p className={styles.feedback} data-type={feedback.type} role="status">{feedback.message}</p>}
      <form className={styles.form} onSubmit={enviar}>
        <div className={styles.formRow}>
          <label>Tipo de solicitação
            <select value={form.categoria} onChange={(event) => setForm((atual) => ({ ...atual, categoria: event.target.value }))}>
              {CATEGORIAS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
            </select>
          </label>
        </div>
        <label>Descreva o pedido
          <textarea required minLength={10} maxLength={4000} value={form.descricao} onChange={(event) => setForm((atual) => ({ ...atual, descricao: event.target.value }))} />
          <small>Para corrigir dados comerciais (razão social, CNPJ), informe o dado correto.</small>
        </label>
        <div className={styles.actions}><button type="submit" className={styles.primaryButton} disabled={enviando}>{enviando ? "Enviando..." : "Registrar solicitação"}</button></div>
      </form>
      <h3 style={{ margin: "22px 0 8px", fontSize: 15 }}>Acompanhamento</h3>
      {estado.carregando && <div className={styles.skeleton}><span /><span /></div>}
      {!estado.carregando && estado.lista.length === 0 && <p className={styles.empty}>Você ainda não fez solicitações.</p>}
      <ul className={styles.list}>
        {estado.lista.map((item) => {
          const [rotulo, tom] = STATUS[item.status] || [item.status, "neutral"];
          return (
            <li key={item._id}>
              <div style={{ minWidth: 0 }}>
                <strong>{item.protocolo} · {ROTULO_CATEGORIA[item.categoria] || item.categoria}</strong>{" "}
                <span className={styles.badge} data-tone={tom}>{rotulo}</span>
                <small>Aberta em {data(item.abertaEm)} · {item.prazoTipo === "legal" ? "prazo legal (LGPD, art. 19, II)" : "previsão interna da Atual Pet (não é prazo legal)"} até {data(item.prazoEm)}</small>
                {item.resposta && <small>Resposta: {item.resposta}</small>}
              </div>
              {["aberta", "em_analise", "aguardando_titular"].includes(item.status) && item.categoria !== "encerramento_conta" && (
                <button type="button" className={styles.ghostButton} onClick={() => cancelar(item._id)}>Cancelar</button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Documentos({ pendencias }) {
  const [aceites, setAceites] = useState(null);
  useEffect(() => {
    api.get("/conta/aceites").then(({ data: resposta }) => setAceites(resposta.aceites)).catch(() => setAceites([]));
  }, []);
  return (
    <section className={styles.panel} aria-labelledby="titulo-documentos">
      <header><div><h2 id="titulo-documentos">Documentos e aceites</h2><p>Versões que você aceitou ou declarou ciência.</p></div></header>
      {pendencias.length > 0 && (
        <p className={styles.feedback} data-type="warning">
          Há documentos atualizados para leitura. <Link to="/atualizacao-termos">Ler e registrar</Link>
        </p>
      )}
      <ul className={styles.list}>
        {Object.entries(DOCUMENTOS).map(([tipo, [rotulo, rota]]) => <li key={tipo}><Link to={rota}>{rotulo}</Link></li>)}
        <li><Link to="/politica-de-cookies">Política de Cookies</Link></li>
      </ul>
      <h3 style={{ margin: "16px 0 8px", fontSize: 15 }}>Histórico</h3>
      {aceites === null && <div className={styles.skeleton}><span /></div>}
      {aceites?.length === 0 && <p className={styles.empty}>Nenhum aceite registrado.</p>}
      {aceites?.length > 0 && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Documento</th><th scope="col">Versão</th><th scope="col">Manifestação</th><th scope="col">Data</th></tr></thead>
            <tbody>
              {aceites.map((item) => (
                <tr key={item._id}>
                  <td>{DOCUMENTOS[item.tipoDocumento]?.[0] || item.tipoDocumento}</td>
                  <td>{item.versao}</td>
                  <td>{item.manifestacao === "aceite" ? "Aceite" : "Ciência"}</td>
                  <td>{data(item.registradoEm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// Confirmação simplificada e imediata (LGPD, art. 19, I).
function ConfirmacaoSimplificada() {
  const [estado, setEstado] = useState({ carregando: false, dados: null, erro: "" });
  const consultar = () => {
    setEstado({ carregando: true, dados: null, erro: "" });
    api.get("/conta/privacidade/confirmacao")
      .then(({ data: resposta }) => setEstado({ carregando: false, dados: resposta, erro: "" }))
      .catch((error) => setEstado({ carregando: false, dados: null, erro: apiMessage(error, "Não foi possível consultar agora.") }));
  };
  return (
    <section className={`${styles.panel} ${styles.full}`} aria-labelledby="titulo-confirmacao">
      <header>
        <div><h2 id="titulo-confirmacao">Confirmação imediata (formato simplificado)</h2><p>Veja agora quais categorias de dados pessoais a Atual Pet trata sobre você, para quê e com quem compartilha. Para a declaração completa, abra uma solicitação abaixo (até 15 dias).</p></div>
        <button type="button" className={styles.secondaryButton} onClick={consultar} disabled={estado.carregando}>{estado.carregando ? "Consultando..." : "Consultar agora"}</button>
      </header>
      {estado.erro && <p className={styles.feedback} data-type="error" role="alert">{estado.erro}</p>}
      {estado.dados && (
        <>
          <p style={{ margin: "0 0 10px", fontSize: 13, color: "var(--text-muted)" }}>Gerado em {data(estado.dados.geradoEm)} · {estado.dados.fundamento}</p>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Categoria</th><th scope="col">Detalhe</th><th scope="col">Finalidade</th></tr></thead>
              <tbody>
                {estado.dados.categorias.map((item) => (
                  <tr key={item.categoria}><td>{item.categoria}</td><td>{item.campos ? item.campos.join(", ") : `${item.quantidade} registro(s)`}</td><td>{item.finalidade}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 style={{ margin: "16px 0 8px", fontSize: 15 }}>Compartilhamento com fornecedores</h3>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{estado.dados.compartilhamento.map((f) => <li key={f.nome}>{f.nome}: {f.finalidade}</li>)}</ul>
        </>
      )}
    </section>
  );
}

function Exportacao() {
  const [baixando, setBaixando] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const baixar = async () => {
    setBaixando(true);
    setFeedback(null);
    try {
      const resposta = await api.get("/conta/privacidade/exportacao", { responseType: "blob" });
      const url = URL.createObjectURL(resposta.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = `meus-dados-central-atual-pet-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback({ type: "success", message: "Arquivo gerado. Guarde-o em local seguro." });
    } catch {
      setFeedback({ type: "error", message: "Não foi possível gerar o arquivo agora. Tente novamente em alguns minutos." });
    } finally {
      setBaixando(false);
    }
  };
  return (
    <section className={styles.panel} aria-labelledby="titulo-exportacao">
      <header><div><h2 id="titulo-exportacao">Baixar meus dados</h2><p>Arquivo JSON com seus dados de conta, pedidos, aceites, consentimentos, sessões e solicitações. Não inclui senhas nem dados de terceiros.</p></div></header>
      {feedback && <p className={styles.feedback} data-type={feedback.type} role="status">{feedback.message}</p>}
      <button type="button" className={styles.secondaryButton} onClick={baixar} disabled={baixando}>{baixando ? "Gerando..." : "Baixar meus dados"}</button>
    </section>
  );
}

function AbaPrivacidade({ dados }) {
  return (
    <div className={styles.grid}>
      <Documentos pendencias={dados.pendencias || []} />
      <section className={styles.panel} aria-labelledby="titulo-preferencias">
        <header><div><h2 id="titulo-preferencias">Preferências e consentimentos</h2><p>Itens opcionais podem ser revogados a qualquer momento.</p></div></header>
        <PrivacyPreferencesPanel />
      </section>
      <ConfirmacaoSimplificada />
      <Exportacao />
      <section className={styles.panel} aria-labelledby="titulo-canal">
        <header><div><h2 id="titulo-canal">Canal de privacidade</h2><p>Dúvidas sobre o tratamento dos seus dados.</p></div></header>
        <p style={{ margin: 0, fontSize: 14 }}>Use o formulário abaixo ou a página pública <Link to="/privacidade">Privacidade e seus dados</Link>. Você também pode reclamar à ANPD em <a href="https://www.gov.br/anpd" target="_blank" rel="noopener noreferrer">gov.br/anpd</a>.</p>
      </section>
      <Solicitacoes />
    </div>
  );
}

export default AbaPrivacidade;
