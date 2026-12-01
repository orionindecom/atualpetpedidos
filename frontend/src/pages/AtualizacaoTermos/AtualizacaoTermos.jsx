import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import api from "../../api/axios";
import LegalMarkdown from "../../components/LegalMarkdown/LegalMarkdown";
import { clearAuthSession, getAuthSession } from "../../utils/authSession";
import { apiMessage } from "../../utils/linkToken";
import LegalLayout from "../Legal/LegalLayout";
import legal from "../Legal/Legal.module.css";
import styles from "./AtualizacaoTermos.module.css";

const ROTULOS = {
  aceite: (titulo) => `Li e aceito os ${titulo}.`,
  ciencia: (titulo) => `Li e estou ciente da ${titulo}.`,
};

// Tela obrigatória de atualização dos documentos (aceite dos Termos e ciência
// da Política, registrados separadamente). Nenhuma caixa vem marcada.
function AtualizacaoTermos() {
  const navigate = useNavigate();
  const sessao = getAuthSession();
  const [estado, setEstado] = useState({ carregando: true, documentos: [], erro: "" });
  const [marcados, setMarcados] = useState({});
  const [enviando, setEnviando] = useState(false);
  const [erroEnvio, setErroEnvio] = useState("");

  useEffect(() => {
    if (!sessao) return undefined;
    let ativo = true;
    api.get("/conta/documentos/pendentes")
      .then(({ data }) => { if (ativo) setEstado({ carregando: false, documentos: data.documentos, erro: "" }); })
      .catch((error) => { if (ativo) setEstado({ carregando: false, documentos: [], erro: apiMessage(error, "Não foi possível carregar os documentos.") }); });
    return () => { ativo = false; };
  }, [sessao?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sessao) return <Navigate to="/login" replace />;

  const { carregando, documentos, erro } = estado;
  const todosMarcados = documentos.length > 0 && documentos.every((doc) => marcados[doc.tipo] === true);

  const sair = async () => {
    try { await api.post("/auth/logout"); } catch { /* sessão já encerrada */ }
    clearAuthSession();
    navigate("/login", { replace: true });
  };

  const registrar = async (event) => {
    event.preventDefault();
    if (!todosMarcados) return;
    setEnviando(true);
    setErroEnvio("");
    try {
      await api.post("/conta/aceites", {
        origem: "tela_atualizacao",
        manifestacoes: documentos.map((doc) => ({ tipo: doc.tipo, documentoId: doc.id, confirmado: marcados[doc.tipo] === true })),
      });
      navigate("/", { replace: true });
    } catch (error) {
      setErroEnvio(apiMessage(error, "Não foi possível registrar. Tente novamente."));
      if (error.response?.data?.code === "DOCUMENTO_DESATUALIZADO") window.location.reload();
    } finally {
      setEnviando(false);
    }
  };

  return (
    <LegalLayout
      eyebrow="Atualização obrigatória"
      title="Atualizamos os documentos da Central"
      description="Para continuar usando a Central Comercial, leia os documentos abaixo e registre sua concordância. Você pode sair e voltar depois."
    >
      {carregando && <div className={legal.skeleton} aria-busy="true" aria-label="Carregando documentos"><span /><span /><span /><span /></div>}
      {!carregando && erro && <p className={legal.error} role="alert">{erro}</p>}
      {!carregando && !erro && documentos.length === 0 && (
        <div className={legal.notice} role="status">
          <strong>Nada pendente</strong>
          Seus aceites estão em dia. <Link to="/">Voltar à Central</Link>
        </div>
      )}
      {!carregando && documentos.length > 0 && (
        <form onSubmit={registrar} className={styles.form}>
          {documentos.map((doc) => (
            <section key={doc.id} className={styles.documento} aria-labelledby={`doc-${doc.tipo}`}>
              <header>
                <h2 id={`doc-${doc.tipo}`}>{doc.titulo}</h2>
                <span>Versão {doc.versao} · vigente desde {new Date(doc.vigenciaEm).toLocaleDateString("pt-BR")}</span>
              </header>
              {doc.resumoAlteracoes && <p className={styles.resumo}><strong>O que mudou:</strong> {doc.resumoAlteracoes}</p>}
              <div className={styles.leitura} tabIndex={0} role="region" aria-label={`Texto completo: ${doc.titulo}`}>
                <LegalMarkdown conteudo={doc.conteudo} ocultarTituloPrincipal />
              </div>
              <label className={styles.confirmacao}>
                <input
                  type="checkbox"
                  checked={marcados[doc.tipo] === true}
                  onChange={(event) => setMarcados((atual) => ({ ...atual, [doc.tipo]: event.target.checked }))}
                />
                <span>{(ROTULOS[doc.manifestacao] || ROTULOS.aceite)(doc.titulo)}</span>
              </label>
            </section>
          ))}
          <p className={styles.nota}>
            A ciência da Política de Privacidade não é um consentimento para outras finalidades. Consentimentos opcionais ficam em Minha conta › Privacidade e podem ser revogados a qualquer momento.
          </p>
          {erroEnvio && <p className={legal.error} role="alert">{erroEnvio}</p>}
          <div className={styles.acoes}>
            <button type="submit" className={legal.primaryButton} disabled={!todosMarcados || enviando}>
              {enviando ? "Registrando..." : "Registrar e continuar"}
            </button>
            <button type="button" className={styles.sair} onClick={sair}>Sair da conta</button>
            <Link to="/privacidade" className={styles.suporte}>Dúvidas? Canal de privacidade</Link>
          </div>
        </form>
      )}
    </LegalLayout>
  );
}

export default AtualizacaoTermos;
