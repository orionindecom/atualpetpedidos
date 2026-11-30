import { useEffect, useState } from "react";
import api from "../../api/axios";
import { apiMessage } from "../../utils/linkToken";
import styles from "./Conta.module.css";

const CONFIRMACAO = "ENCERRAR MINHA CONTA";
const STATUS = {
  em_analise: "Em análise pela Atual Pet",
  aberta: "Aberta",
  aguardando_titular: "Aguardando informações suas",
  concluida: "Concluída",
  indeferida: "Indeferida",
  cancelada: "Cancelada",
};

function AbaEncerramento({ dados }) {
  const mfaAtivo = dados.perfil.mfa.ativo;
  const [estado, setEstado] = useState({ carregando: true, solicitacao: null });
  const [campos, setCampos] = useState({ senha: "", codigo: "", motivo: "", confirmacao: "" });
  const [enviando, setEnviando] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const carregar = () => api.get("/conta/encerramento")
    .then(({ data }) => setEstado({ carregando: false, solicitacao: data.solicitacao }))
    .catch(() => setEstado({ carregando: false, solicitacao: null }));
  useEffect(() => { carregar(); }, []);

  const alterar = (campo) => (event) => setCampos((atual) => ({ ...atual, [campo]: event.target.value }));
  const emAndamento = estado.solicitacao && ["aberta", "em_analise", "aguardando_titular"].includes(estado.solicitacao.status);

  const enviar = async (event) => {
    event.preventDefault();
    setEnviando(true);
    setFeedback(null);
    try {
      const { data } = await api.post("/conta/encerramento", campos);
      setFeedback({ type: "success", message: `Pedido registrado (protocolo ${data.protocolo}). Você receberá a confirmação por e-mail.` });
      setCampos({ senha: "", codigo: "", motivo: "", confirmacao: "" });
      carregar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível registrar o pedido.") });
    } finally {
      setEnviando(false);
    }
  };

  const cancelar = async () => {
    try {
      await api.post(`/conta/privacidade/solicitacoes/${estado.solicitacao._id || ""}/cancelar`);
      carregar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Para cancelar, use a aba Privacidade › Acompanhamento.") });
    }
  };

  return (
    <div className={styles.grid}>
      <section className={styles.panel} aria-labelledby="titulo-consequencias">
        <header><div><h2 id="titulo-consequencias">O que acontece ao encerrar</h2><p>Leia antes de pedir.</p></div></header>
        <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 8, fontSize: 14, lineHeight: 1.5 }}>
          <li>O pedido é analisado pela Atual Pet, porque a Central envolve pedidos, faturamento e contratos.</li>
          <li>Após o encerramento, o acesso é bloqueado, as sessões são encerradas e seus dados pessoais elegíveis são eliminados ou anonimizados.</li>
          <li>Pedidos, notas e registros fiscais, logísticos e de auditoria são conservados pelo prazo legal, com acesso restrito.</li>
          <li>Participações e cupons válidos em campanhas são mantidos conforme o regulamento.</li>
          <li>Pedidos em andamento ou carteiras de clientes precisam ser resolvidos antes.</li>
          <li>Encerrar a conta individual não encerra o contrato comercial da empresa.</li>
        </ul>
      </section>

      <section className={styles.panel} aria-labelledby="titulo-pedido">
        <header><div><h2 id="titulo-pedido">Pedir encerramento</h2><p>Confirmamos sua identidade com a senha{mfaAtivo ? " e o código do autenticador" : ""}.</p></div></header>
        {feedback && <p className={styles.feedback} data-type={feedback.type} role="status">{feedback.message}</p>}
        {estado.carregando && <div className={styles.skeleton}><span /><span /></div>}
        {!estado.carregando && estado.solicitacao && (
          <p className={styles.feedback} data-type={emAndamento ? "warning" : "info"}>
            Último pedido: {estado.solicitacao.protocolo} — {STATUS[estado.solicitacao.status] || estado.solicitacao.status}
            {estado.solicitacao.resposta ? `. ${estado.solicitacao.resposta}` : ""}
          </p>
        )}
        {emAndamento && <button type="button" className={styles.secondaryButton} onClick={cancelar}>Desistir do encerramento</button>}
        {!estado.carregando && !emAndamento && (
          <form className={styles.form} onSubmit={enviar}>
            <label>Motivo (opcional)<textarea maxLength={4000} value={campos.motivo} onChange={alterar("motivo")} /></label>
            <div className={styles.formRow}>
              <label>Senha atual<input type="password" autoComplete="current-password" required value={campos.senha} onChange={alterar("senha")} /></label>
              {mfaAtivo && <label>Código do autenticador<input inputMode="numeric" autoComplete="one-time-code" maxLength={11} required value={campos.codigo} onChange={alterar("codigo")} /></label>}
            </div>
            <label>Digite <strong>{CONFIRMACAO}</strong> para confirmar<input required autoComplete="off" value={campos.confirmacao} onChange={alterar("confirmacao")} /></label>
            <div className={styles.actions}>
              <button type="submit" className={styles.dangerButton} disabled={enviando || campos.confirmacao !== CONFIRMACAO}>{enviando ? "Enviando..." : "Pedir encerramento da conta"}</button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

export default AbaEncerramento;
