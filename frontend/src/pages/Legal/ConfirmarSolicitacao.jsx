import { useState } from "react";
import publicApi from "../../api/publicApi";
import { apiMessage, readTokenFromLocation } from "../../utils/linkToken";
import LegalLayout from "./LegalLayout";
import styles from "./Legal.module.css";

// Confirmação da solicitação pública (só ocorre ao clicar no botão).
function ConfirmarSolicitacao() {
  const [token] = useState(() => readTokenFromLocation());
  const [resultado, setResultado] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const confirmar = async () => {
    setEnviando(true);
    try {
      const { data } = await publicApi.post("/public/privacidade/solicitacoes/confirmar", { token });
      setResultado({ ok: true, mensagem: `${data.message} Protocolo: ${data.protocolo}.` });
    } catch (error) {
      setResultado({ ok: false, mensagem: apiMessage(error, "Link inválido ou expirado.") });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <LegalLayout eyebrow="LGPD" title="Confirmar solicitação" description="Confirme que você fez a solicitação de privacidade enviada para este e-mail.">
      {!token && !resultado && <p className={styles.error} role="alert">Link incompleto. Abra o link diretamente do e-mail recebido.</p>}
      {resultado && <p className={resultado.ok ? styles.success : styles.error} role="status">{resultado.mensagem}</p>}
      {token && !resultado && (
        <button type="button" className={styles.primaryButton} onClick={confirmar} disabled={enviando}>
          {enviando ? "Confirmando..." : "Confirmar minha solicitação"}
        </button>
      )}
    </LegalLayout>
  );
}

export default ConfirmarSolicitacao;
