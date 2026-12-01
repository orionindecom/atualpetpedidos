import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import Navbar from "../../components/Navbar/Navbar";
import VisaoGeral from "./VisaoGeral";
import DocumentosAdmin from "./DocumentosAdmin";
import AceitesAdmin from "./AceitesAdmin";
import SolicitacoesAdmin from "./SolicitacoesAdmin";
import { AuditoriaAdmin, ConfiguracaoAdmin, EmailsAdmin } from "./OutrasAbas";
import RecuperacaoMfa from "./RecuperacaoMfa";
import RetencaoAdmin from "./RetencaoAdmin";
import styles from "../MinhaConta/Conta.module.css";

const ABAS = [
  { id: "visao", rotulo: "Visão geral", Componente: VisaoGeral },
  { id: "solicitacoes", rotulo: "Solicitações", Componente: SolicitacoesAdmin },
  { id: "documentos", rotulo: "Documentos", Componente: DocumentosAdmin },
  { id: "aceites", rotulo: "Aceites", Componente: AceitesAdmin },
  { id: "emails", rotulo: "E-mails", Componente: EmailsAdmin },
  { id: "mfa", rotulo: "Recuperação de 2FA", Componente: RecuperacaoMfa },
  { id: "retencao", rotulo: "Retenção", Componente: RetencaoAdmin },
  { id: "auditoria", rotulo: "Auditoria", Componente: AuditoriaAdmin },
  { id: "configuracao", rotulo: "Configuração", Componente: ConfiguracaoAdmin },
];

// Módulo "Privacidade e LGPD". O acesso é validado no backend (permissão `privacidade`).
function AdminPrivacidade() {
  const [params, setParams] = useSearchParams();
  const atual = ABAS.find((item) => item.id === params.get("aba")) || ABAS[0];
  const escolher = (id) => setParams(id === "visao" ? {} : { aba: id }, { replace: true });
  const mover = (event, indice) => {
    if (!["ArrowRight", "ArrowLeft"].includes(event.key)) return;
    const proximo = ABAS[(indice + (event.key === "ArrowRight" ? 1 : -1) + ABAS.length) % ABAS.length];
    escolher(proximo.id);
    document.getElementById(`aba-lgpd-${proximo.id}`)?.focus();
  };
  const { Componente } = atual;
  // No celular, a aba ativa pode ficar fora da área visível da barra de abas.
  useEffect(() => {
    document.getElementById(`aba-lgpd-${atual.id}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [atual.id]);

  return (
    <>
      <Navbar />
      <main className={styles.container}>
        <header className={styles.header}>
          <span>Governança</span>
          <h1>Privacidade e LGPD</h1>
          <p>Documentos legais, aceites, solicitações dos titulares, e-mails transacionais e auditoria. Não declara conformidade: os documentos dependem de validação jurídica.</p>
        </header>
        <div className={styles.tabs} role="tablist" aria-label="Seções de privacidade">
          {ABAS.map((item, indice) => (
            <button
              key={item.id}
              id={`aba-lgpd-${item.id}`}
              type="button"
              role="tab"
              aria-selected={atual.id === item.id}
              aria-controls="painel-lgpd"
              tabIndex={atual.id === item.id ? 0 : -1}
              onClick={() => escolher(item.id)}
              onKeyDown={(event) => mover(event, indice)}
            >
              {item.rotulo}
            </button>
          ))}
        </div>
        <section id="painel-lgpd" role="tabpanel" aria-labelledby={`aba-lgpd-${atual.id}`}>
          <Componente irPara={escolher} />
        </section>
      </main>
    </>
  );
}

export default AdminPrivacidade;
