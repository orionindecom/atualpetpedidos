import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import api from "../../api/axios";
import Navbar from "../../components/Navbar/Navbar";
import { apiMessage } from "../../utils/linkToken";
import AbaDados from "./AbaDados";
import AbaSeguranca from "./AbaSeguranca";
import AbaPrivacidade from "./AbaPrivacidade";
import AbaEncerramento from "./AbaEncerramento";
import styles from "./Conta.module.css";

const ABAS = [
  { id: "dados", rotulo: "Meus dados" },
  { id: "seguranca", rotulo: "Segurança" },
  { id: "privacidade", rotulo: "Privacidade" },
  { id: "encerramento", rotulo: "Encerramento de conta" },
];

function MinhaConta() {
  const [params, setParams] = useSearchParams();
  const aba = ABAS.some((item) => item.id === params.get("aba")) ? params.get("aba") : "dados";
  const [estado, setEstado] = useState({ carregando: true, dados: null, erro: "" });
  const [versao, setVersao] = useState(0);
  const carregar = useCallback(() => setVersao((atual) => atual + 1), []);

  useEffect(() => {
    document.getElementById(`aba-${aba}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [aba]);

  useEffect(() => {
    let ativo = true;
    api.get("/conta/perfil")
      .then(({ data }) => { if (ativo) setEstado({ carregando: false, dados: data, erro: "" }); })
      .catch((error) => { if (ativo) setEstado({ carregando: false, dados: null, erro: apiMessage(error, "Não foi possível carregar sua conta.") }); });
    return () => { ativo = false; };
  }, [versao]);

  const escolher = (id) => setParams(id === "dados" ? {} : { aba: id }, { replace: true });
  const mover = (event, indice) => {
    if (!["ArrowRight", "ArrowLeft"].includes(event.key)) return;
    const proximo = (indice + (event.key === "ArrowRight" ? 1 : -1) + ABAS.length) % ABAS.length;
    escolher(ABAS[proximo].id);
    document.getElementById(`aba-${ABAS[proximo].id}`)?.focus();
  };

  return (
    <>
      <Navbar />
      <main className={styles.container}>
        <header className={styles.header}>
          <span>Conta</span>
          <h1>Minha conta</h1>
          <p>Gerencie seus dados, a segurança do acesso, a privacidade e o encerramento da conta.</p>
        </header>

        <div className={styles.tabs} role="tablist" aria-label="Seções da conta">
          {ABAS.map((item, indice) => (
            <button
              key={item.id}
              id={`aba-${item.id}`}
              type="button"
              role="tab"
              aria-selected={aba === item.id}
              aria-controls={`painel-${item.id}`}
              tabIndex={aba === item.id ? 0 : -1}
              onClick={() => escolher(item.id)}
              onKeyDown={(event) => mover(event, indice)}
            >
              {item.rotulo}
            </button>
          ))}
        </div>

        <section id={`painel-${aba}`} role="tabpanel" aria-labelledby={`aba-${aba}`}>
          {estado.carregando && <div className={styles.skeleton} aria-busy="true" aria-label="Carregando"><span /><span /><span /><span /></div>}
          {!estado.carregando && estado.erro && <p className={styles.feedback} data-type="error" role="alert">{estado.erro}</p>}
          {!estado.carregando && estado.dados && (
            <>
              {aba === "dados" && <AbaDados dados={estado.dados} onAtualizar={carregar} />}
              {aba === "seguranca" && <AbaSeguranca dados={estado.dados} onAtualizar={carregar} />}
              {aba === "privacidade" && <AbaPrivacidade dados={estado.dados} />}
              {aba === "encerramento" && <AbaEncerramento dados={estado.dados} />}
            </>
          )}
        </section>
      </main>
    </>
  );
}

export default MinhaConta;
