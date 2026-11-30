import { useEffect, useState } from "react";
import api from "../../api/axios";
import { apiMessage } from "../../utils/linkToken";
import { data } from "./comum";
import { Feedback, Reautenticacao } from "./ComumUi";
import styles from "../MinhaConta/Conta.module.css";

const CONFIRMACAO = "REDEFINIR 2FA";

function FormularioRedefinicao({ usuario, metodos, onConcluido, onCancelar }) {
  const [campos, setCampos] = useState({ metodo: "", motivo: "", confirmacao: "", senha: "", codigo: "" });
  const [feedback, setFeedback] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const alterar = (campo) => (event) => setCampos((atual) => ({ ...atual, [campo]: event.target.value }));
  const pronto = campos.metodo && campos.motivo.trim().length >= 20 && campos.confirmacao === CONFIRMACAO && campos.senha;

  const enviar = async (event) => {
    event.preventDefault();
    if (!pronto) return;
    setEnviando(true);
    setFeedback(null);
    try {
      const { data: resposta } = await api.post(`/admin/privacidade/usuarios/${usuario._id}/2fa/redefinir`, campos);
      onConcluido(resposta.message);
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível redefinir o 2FA.") });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={enviar} style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-default)" }}>
      <h3 style={{ margin: 0, fontSize: 15 }}>Redefinir 2FA de {usuario.nomeResponsavel || usuario.email}</h3>
      <p className={styles.feedback} data-type="warning">
        Use somente a pedido do titular, depois de confirmar a identidade por um canal independente do e-mail e da senha da conta.
        O 2FA e todos os códigos de recuperação serão removidos, as sessões encerradas e o titular avisado por e-mail.
        {usuario.privilegiada && " Conta privilegiada: exige administrador com 2FA ativo."}
      </p>
      <Feedback valor={feedback} />
      <label>Como a identidade foi confirmada
        <select required value={campos.metodo} onChange={alterar("metodo")}>
          <option value="">Selecione</option>
          {Object.entries(metodos).map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
        </select>
      </label>
      <label>Justificativa (registrada na auditoria)
        <textarea required minLength={20} maxLength={300} value={campos.motivo} onChange={alterar("motivo")} />
        <small>Descreva o pedido do titular, data e quem confirmou a identidade. Mínimo de 20 caracteres.</small>
      </label>
      <Reautenticacao valores={campos} onChange={(valor) => setCampos((atual) => ({ ...atual, ...valor }))} />
      <label>Digite <strong>{CONFIRMACAO}</strong> para confirmar<input autoComplete="off" required value={campos.confirmacao} onChange={alterar("confirmacao")} /></label>
      <div className={styles.actions}>
        <button type="submit" className={styles.dangerButton} disabled={!pronto || enviando}>{enviando ? "Redefinindo..." : "Redefinir 2FA"}</button>
        <button type="button" className={styles.ghostButton} onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  );
}

// Recuperação administrativa do segundo fator. Exige as permissões
// `privacidade` e `usuarios` (validadas no backend).
function RecuperacaoMfa() {
  const [busca, setBusca] = useState("");
  const [estado, setEstado] = useState({ carregando: false, usuarios: [], metodos: {}, erro: "" });
  const [selecionado, setSelecionado] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const termo = busca.trim();
    if (termo.length < 3) return undefined;
    let ativo = true;
    const temporizador = setTimeout(() => {
      api.get("/admin/privacidade/usuarios", { params: { busca: termo } })
        .then(({ data: resposta }) => { if (ativo) setEstado({ carregando: false, usuarios: resposta.usuarios, metodos: resposta.metodos, erro: "" }); })
        .catch((error) => { if (ativo) setEstado({ carregando: false, usuarios: [], metodos: {}, erro: apiMessage(error, "Não foi possível buscar.") }); });
    }, 300);
    return () => { ativo = false; clearTimeout(temporizador); };
  }, [busca, versao]);

  return (
    <section className={styles.panel} aria-labelledby="titulo-recuperacao-mfa">
      <header>
        <div>
          <h2 id="titulo-recuperacao-mfa">Recuperação de 2FA</h2>
          <p>Para titulares que perderam o aplicativo autenticador e os códigos de recuperação. Não concede acesso: o titular ainda precisa da senha.</p>
        </div>
      </header>
      <Feedback valor={feedback} />
      <div className={styles.filters}>
        <label>Buscar conta (nome ou e-mail)
          <input type="search" minLength={3} maxLength={80} value={busca} onChange={(event) => { setBusca(event.target.value); setSelecionado(null); }} />
        </label>
      </div>
      {estado.erro && <p className={styles.feedback} data-type="error" role="alert">{estado.erro}</p>}
      {busca.trim().length >= 3 && !estado.erro && estado.usuarios.length === 0 && <p className={styles.empty}>Nenhuma conta encontrada.</p>}
      <ul className={styles.list}>
        {estado.usuarios.map((usuario) => (
          <li key={usuario._id}>
            <div>
              <strong>{usuario.nomeResponsavel || usuario.nomeFantasia}</strong>{" "}
              <span className={styles.badge} data-tone={usuario.mfaAtivo ? "success" : "neutral"}>{usuario.mfaAtivo ? "2FA ativo" : "Sem 2FA"}</span>
              {usuario.privilegiada && <span className={styles.badge} data-tone="warning" style={{ marginLeft: 6 }}>Privilegiada</span>}
              <small>{usuario.email} · {usuario.tipo}{usuario.mfaAtivadoEm ? ` · 2FA desde ${data(usuario.mfaAtivadoEm)}` : ""}</small>
            </div>
            {usuario.mfaAtivo && <button type="button" className={styles.ghostButton} onClick={() => { setSelecionado(usuario); setFeedback(null); }}>Redefinir 2FA</button>}
          </li>
        ))}
      </ul>
      {selecionado && (
        <FormularioRedefinicao
          key={selecionado._id}
          usuario={selecionado}
          metodos={estado.metodos}
          onCancelar={() => setSelecionado(null)}
          onConcluido={(mensagem) => { setSelecionado(null); setFeedback({ type: "success", message: mensagem }); setVersao((v) => v + 1); }}
        />
      )}
    </section>
  );
}

export default RecuperacaoMfa;
