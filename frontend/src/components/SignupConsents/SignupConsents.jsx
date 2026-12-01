import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import publicApi from "../../api/publicApi";
import styles from "./SignupConsents.module.css";

// Manifestações no cadastro: aceite dos Termos e ciência da Política, separadas
// e desmarcadas. Só aparecem quando há versões publicadas; sem elas, o cadastro
// segue como antes e o aceite é pedido no primeiro acesso.
function SignupConsents({ marcados, onChange, onDocumentos, erro }) {
  const [documentos, setDocumentos] = useState([]);

  useEffect(() => {
    let ativo = true;
    publicApi.get("/public/legal/documentos")
      .then(({ data }) => {
        if (!ativo) return;
        const publicados = data.documentos.filter((doc) => ["termos_uso", "politica_privacidade"].includes(doc.tipo) && doc.publicado);
        setDocumentos(publicados);
        onDocumentos?.(publicados);
      })
      .catch(() => {});
    return () => { ativo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (documentos.length === 0) {
    return (
      <p className={styles.aviso}>
        Seus dados serão usados para analisar o cadastro e manter a relação comercial. Saiba mais em{" "}
        <Link to="/politica-de-privacidade" target="_blank">Política de Privacidade</Link>.
      </p>
    );
  }

  return (
    <fieldset className={styles.grupo} aria-describedby={erro ? "cadastro-aceites-erro" : undefined}>
      <legend>Documentos da Central</legend>
      {documentos.map((doc) => (
        <label key={doc.tipo} className={styles.item}>
          <input type="checkbox" checked={marcados[doc.tipo] === true} onChange={(event) => onChange({ ...marcados, [doc.tipo]: event.target.checked })} />
          <span>
            {doc.tipo === "termos_uso" ? "Li e aceito os " : "Li e estou ciente da "}
            <Link to={doc.tipo === "termos_uso" ? "/termos-de-uso" : "/politica-de-privacidade"} target="_blank">{doc.titulo}</Link>
            {` (versão ${doc.versao}).`}
          </span>
        </label>
      ))}
      {erro && <small id="cadastro-aceites-erro" className={styles.erro} role="alert">{erro}</small>}
    </fieldset>
  );
}

export default SignupConsents;
