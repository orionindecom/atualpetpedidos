import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import publicApi from "../../api/publicApi";
import LegalMarkdown from "../../components/LegalMarkdown/LegalMarkdown";
import LegalLayout from "./LegalLayout";
import styles from "./Legal.module.css";

const TITULOS = {
  termos_uso: "Termos de Uso",
  politica_privacidade: "Política de Privacidade",
  politica_cookies: "Política de Cookies",
  aviso_privacidade_natal_2026: "Aviso de Privacidade — Natal Premiado 2026",
};

const formatarData = (data) => (data ? new Date(data).toLocaleDateString("pt-BR") : "");

// Página pública de um documento legal. Exibe apenas versões publicadas;
// a versão pode ser escolhida pela URL (/termos-de-uso/versoes/1.0).
function DocumentoLegalPage({ tipo, caminho }) {
  const { versao } = useParams();
  const [estado, setEstado] = useState({ carregando: true, documento: null, versoes: [], erro: "" });

  useEffect(() => {
    let ativo = true;
    const rota = versao ? `/public/legal/documentos/${tipo}/versoes/${encodeURIComponent(versao)}` : `/public/legal/documentos/${tipo}`;
    Promise.all([
      publicApi.get(rota).then((r) => r.data.documento).catch((error) => {
        if (error.response?.status === 404) return null;
        throw error;
      }),
      publicApi.get(`/public/legal/documentos/${tipo}/versoes`).then((r) => r.data.versoes).catch(() => []),
    ])
      .then(([documento, versoes]) => { if (ativo) setEstado({ carregando: false, documento, versoes, erro: "" }); })
      .catch(() => { if (ativo) setEstado({ carregando: false, documento: null, versoes: [], erro: "Não foi possível carregar o documento agora." }); });
    return () => { ativo = false; };
  }, [tipo, versao]);

  const { carregando, documento, versoes, erro } = estado;
  const titulo = documento?.titulo || TITULOS[tipo];

  const aside = versoes.length > 0 && (
    <>
      <h2>Versões publicadas</h2>
      <ul>
        {versoes.map((item) => (
          <li key={item._id}>
            <Link to={`${caminho}/versoes/${item.versao}`}>Versão {item.versao}</Link>
            {" "}— vigente desde {formatarData(item.vigenciaEm)}
          </li>
        ))}
      </ul>
    </>
  );

  return (
    <LegalLayout eyebrow="Documentos da Central" title={titulo} aside={aside}>
      {carregando && <div className={styles.skeleton} aria-busy="true" aria-label="Carregando documento"><span /><span /><span /><span /><span /><span /></div>}
      {!carregando && erro && <p className={styles.error} role="alert">{erro}</p>}
      {!carregando && !erro && !documento && (
        <div className={styles.notice} role="status">
          <strong>Documento em elaboração</strong>
          A versão oficial será publicada após a validação jurídica. Enquanto isso, dúvidas sobre dados pessoais podem ser enviadas pela página <Link to="/privacidade">Privacidade e seus dados</Link>.
        </div>
      )}
      {!carregando && documento && (
        <>
          <p className={styles.versionMeta}>
            <span>Versão {documento.versao}</span>
            <span>Vigente desde {formatarData(documento.vigenciaEm)}</span>
            <span title={documento.hashConteudo}>Código de integridade: {documento.hashConteudo?.slice(0, 12)}…</span>
          </p>
          {documento.resumoAlteracoes && <div className={styles.notice}><strong>O que mudou</strong>{documento.resumoAlteracoes}</div>}
          <LegalMarkdown conteudo={documento.conteudo} ocultarTituloPrincipal />
        </>
      )}
    </LegalLayout>
  );
}

export default DocumentoLegalPage;
