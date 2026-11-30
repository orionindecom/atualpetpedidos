import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import QRCode from "qrcode";
import api from "../../api/axios";
import { clearAuthSession } from "../../utils/authSession";
import { apiMessage } from "../../utils/linkToken";
import styles from "./Conta.module.css";
import { PASSWORD_HINT, PASSWORD_MIN } from "../../utils/passwordPolicy";

const EVENTOS = {
  login_sucesso: "Acesso realizado",
  login_falha: "Tentativa de acesso com senha incorreta",
  login_bloqueado: "Acesso bloqueado temporariamente",
  login_mfa_falha: "Código de verificação incorreto",
  logout: "Saída da conta",
  senha_recuperacao_solicitada: "Recuperação de senha solicitada",
  senha_redefinida: "Senha redefinida",
  senha_alterada: "Senha alterada",
  email_alteracao_solicitada: "Alteração de e-mail solicitada",
  email_alterado: "E-mail alterado",
  email_alteracao_cancelada: "Alteração de e-mail cancelada",
  email_verificado: "E-mail verificado",
  sessao_encerrada: "Sessão encerrada",
  sessoes_encerradas: "Outras sessões encerradas",
  mfa_ativado: "Verificação em duas etapas ativada",
  mfa_desativado: "Verificação em duas etapas desativada",
  mfa_codigos_regenerados: "Novos códigos de recuperação gerados",
  mfa_codigo_recuperacao_usado: "Código de recuperação usado",
  mfa_redefinido_admin: "2FA removido pela administração",
  perfil_atualizado: "Dados da conta atualizados",
  aceite_registrado: "Aceite de documentos registrado",
  consentimento_registrado: "Preferência de privacidade registrada",
  dados_exportados: "Dados pessoais exportados",
  solicitacao_lgpd_aberta: "Solicitação de privacidade aberta",
  solicitacao_lgpd_atualizada: "Solicitação de privacidade atualizada",
  encerramento_solicitado: "Encerramento de conta solicitado",
};

const data = (valor) => (valor ? new Date(valor).toLocaleString("pt-BR") : "—");

const salvarToken = (token) => {
  if (!token) return;
  try { localStorage.setItem("token", token); } catch { /* armazenamento indisponível */ }
};

function Feedback({ valor }) {
  if (!valor) return null;
  return <p className={styles.feedback} data-type={valor.type} role={valor.type === "error" ? "alert" : "status"}>{valor.message}</p>;
}

function AlterarSenha({ mfaAtivo }) {
  const [campos, setCampos] = useState({ senhaAtual: "", novaSenha: "", confirmacaoSenha: "", codigo: "" });
  const [enviando, setEnviando] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const alterar = (campo) => (event) => setCampos((atual) => ({ ...atual, [campo]: event.target.value }));

  const enviar = async (event) => {
    event.preventDefault();
    if (campos.novaSenha !== campos.confirmacaoSenha) { setFeedback({ type: "error", message: "A confirmação não confere com a nova senha." }); return; }
    setEnviando(true);
    setFeedback(null);
    try {
      const { data: resposta } = await api.post("/conta/senha", campos);
      salvarToken(resposta.token);
      setCampos({ senhaAtual: "", novaSenha: "", confirmacaoSenha: "", codigo: "" });
      setFeedback({ type: "success", message: resposta.message });
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível alterar a senha.") });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="titulo-senha">
      <header><div><h2 id="titulo-senha">Alterar senha</h2><p>{PASSWORD_HINT} Não é preciso trocar a senha periodicamente.</p></div></header>
      <Feedback valor={feedback} />
      <form className={styles.form} onSubmit={enviar}>
        <label>Senha atual<input type="password" autoComplete="current-password" required value={campos.senhaAtual} onChange={alterar("senhaAtual")} /></label>
        <div className={styles.formRow}>
          <label>Nova senha<input type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={campos.novaSenha} onChange={alterar("novaSenha")} /></label>
          <label>Confirmar nova senha<input type="password" autoComplete="new-password" required value={campos.confirmacaoSenha} onChange={alterar("confirmacaoSenha")} /></label>
        </div>
        {mfaAtivo && <label>Código do autenticador<input inputMode="numeric" autoComplete="one-time-code" maxLength={11} required value={campos.codigo} onChange={alterar("codigo")} /><small>Ou um código de recuperação.</small></label>}
        <div className={styles.actions}><button type="submit" className={styles.primaryButton} disabled={enviando}>{enviando ? "Salvando..." : "Alterar senha"}</button></div>
      </form>
    </section>
  );
}

function AlterarEmail({ perfil, mfaAtivo, onAtualizar }) {
  const [campos, setCampos] = useState({ novoEmail: "", senha: "", codigo: "" });
  const [enviando, setEnviando] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const pendente = perfil.alteracaoEmail;
  const alterar = (campo) => (event) => setCampos((atual) => ({ ...atual, [campo]: event.target.value }));

  const enviar = async (event) => {
    event.preventDefault();
    setEnviando(true);
    setFeedback(null);
    try {
      const { data: resposta } = await api.post("/conta/email", campos);
      setCampos({ novoEmail: "", senha: "", codigo: "" });
      setFeedback({ type: "success", message: resposta.message });
      onAtualizar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível solicitar a alteração.") });
    } finally {
      setEnviando(false);
    }
  };

  const cancelar = async () => {
    try {
      await api.delete("/conta/email/alteracao");
      setFeedback({ type: "success", message: "Alteração cancelada." });
      onAtualizar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível cancelar.") });
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="titulo-email">
      <header><div><h2 id="titulo-email">Alterar e-mail de acesso</h2><p>Atual: <strong>{perfil.email}</strong>. A troca só vale após a confirmação pelo link enviado ao novo endereço.</p></div></header>
      <Feedback valor={feedback} />
      {pendente && (
        <p className={styles.feedback} data-type="warning">
          Alteração pendente para {pendente.novoEmail} até {data(pendente.expiraEm)}.
          {pendente.exigeConfirmacaoAntigo && " Sua conta é privilegiada: confirme também pelo e-mail atual."}{" "}
          <button type="button" className={styles.ghostButton} onClick={cancelar}>Cancelar alteração</button>
        </p>
      )}
      <form className={styles.form} onSubmit={enviar}>
        <label>Novo e-mail<input type="email" autoComplete="email" required maxLength={254} value={campos.novoEmail} onChange={alterar("novoEmail")} /></label>
        <div className={styles.formRow}>
          <label>Senha atual<input type="password" autoComplete="current-password" required value={campos.senha} onChange={alterar("senha")} /></label>
          {mfaAtivo && <label>Código do autenticador<input inputMode="numeric" autoComplete="one-time-code" maxLength={11} required value={campos.codigo} onChange={alterar("codigo")} /></label>}
        </div>
        <div className={styles.actions}><button type="submit" className={styles.secondaryButton} disabled={enviando}>{enviando ? "Enviando..." : "Enviar link de confirmação"}</button></div>
      </form>
    </section>
  );
}

function DoisFatores({ dados, onAtualizar }) {
  const { perfil, mfa } = dados;
  const [etapa, setEtapa] = useState("inicio");
  const [senha, setSenha] = useState("");
  const [codigo, setCodigo] = useState("");
  const [configuracao, setConfiguracao] = useState(null);
  const [qr, setQr] = useState("");
  const [codigos, setCodigos] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (!configuracao?.uri) return undefined;
    let ativo = true;
    // QR gerado no próprio navegador: o segredo não é enviado a nenhum serviço externo.
    QRCode.toDataURL(configuracao.uri, { margin: 1, width: 360 }).then((url) => { if (ativo) setQr(url); }).catch(() => setQr(""));
    return () => { ativo = false; };
  }, [configuracao]);

  const executar = async (acao) => {
    setEnviando(true);
    setFeedback(null);
    try {
      await acao();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível concluir.") });
    } finally {
      setEnviando(false);
    }
  };

  const iniciar = (event) => {
    event.preventDefault();
    executar(async () => {
      const { data: resposta } = await api.post("/conta/2fa/iniciar", { senha });
      setConfiguracao(resposta);
      setSenha("");
      setEtapa("configurar");
    });
  };

  const confirmar = (event) => {
    event.preventDefault();
    executar(async () => {
      const { data: resposta } = await api.post("/conta/2fa/confirmar", { codigo });
      setCodigos(resposta.codigosRecuperacao);
      setConfiguracao(null);
      setCodigo("");
      setEtapa("codigos");
      onAtualizar();
    });
  };

  const desativar = (event) => {
    event.preventDefault();
    executar(async () => {
      await api.post("/conta/2fa/desativar", { senha, codigo });
      setSenha(""); setCodigo(""); setEtapa("inicio");
      setFeedback({ type: "success", message: "Verificação em duas etapas desativada." });
      onAtualizar();
    });
  };

  const regenerar = (event) => {
    event.preventDefault();
    executar(async () => {
      const { data: resposta } = await api.post("/conta/2fa/codigos-recuperacao", { senha, codigo });
      setSenha(""); setCodigo("");
      setCodigos(resposta.codigosRecuperacao);
      setEtapa("codigos");
    });
  };

  return (
    <section className={`${styles.panel} ${styles.full}`} aria-labelledby="titulo-2fa">
      <header>
        <div>
          <h2 id="titulo-2fa">Verificação em duas etapas (2FA)</h2>
          <p>Além da senha, peça um código do aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Authy etc.).</p>
        </div>
        <span className={styles.badge} data-tone={perfil.mfa.ativo ? "success" : mfa.obrigatorio ? "danger" : "neutral"}>
          {perfil.mfa.ativo ? "Ativa" : mfa.obrigatorio ? "Obrigatória para o seu perfil" : "Desativada"}
        </span>
      </header>
      <Feedback valor={feedback} />
      {!mfa.disponivel && !perfil.mfa.ativo && <p className={styles.feedback} data-type="info">A verificação em duas etapas ainda não está disponível neste ambiente.</p>}

      {etapa === "codigos" && codigos && (
        <div>
          <p className={styles.feedback} data-type="warning">Guarde estes códigos em local seguro. Cada um funciona uma única vez se você perder o celular. Eles não serão exibidos novamente.</p>
          <ul className={styles.codes} aria-label="Códigos de recuperação">{codigos.map((item) => <li key={item}>{item}</li>)}</ul>
          <div className={styles.actions}>
            <button type="button" className={styles.secondaryButton} onClick={() => navigator.clipboard?.writeText(codigos.join("\n"))}>Copiar códigos</button>
            <button type="button" className={styles.primaryButton} onClick={() => { setCodigos(null); setEtapa("inicio"); }}>Já guardei os códigos</button>
          </div>
        </div>
      )}

      {etapa === "configurar" && configuracao && (
        <form className={styles.form} onSubmit={confirmar}>
          <div className={styles.qr}>
            {qr ? <img src={qr} alt="QR code para configurar o aplicativo autenticador" /> : <div className={styles.empty}>Gerando QR code…</div>}
            <div className={styles.form}>
              <p style={{ margin: 0, fontSize: 14 }}>1. Escaneie o QR code no aplicativo autenticador. Sem câmera? Digite a chave:</p>
              <code className={styles.secret}>{configuracao.segredo.match(/.{1,4}/g).join(" ")}</code>
              <p style={{ margin: 0, fontSize: 14 }}>2. Digite o código de 6 dígitos mostrado no aplicativo.</p>
              <label>Código<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={codigo} onChange={(event) => setCodigo(event.target.value.replace(/\D/g, ""))} /></label>
              <div className={styles.actions}>
                <button type="submit" className={styles.primaryButton} disabled={enviando}>{enviando ? "Confirmando..." : "Ativar"}</button>
                <button type="button" className={styles.ghostButton} onClick={() => { setConfiguracao(null); setEtapa("inicio"); }}>Cancelar</button>
              </div>
            </div>
          </div>
        </form>
      )}

      {etapa === "inicio" && !perfil.mfa.ativo && mfa.disponivel && (
        <form className={styles.form} onSubmit={iniciar}>
          <label>Confirme sua senha para começar<input type="password" autoComplete="current-password" required value={senha} onChange={(event) => setSenha(event.target.value)} /></label>
          <div className={styles.actions}><button type="submit" className={styles.primaryButton} disabled={enviando}>Configurar verificação em duas etapas</button></div>
        </form>
      )}

      {etapa === "inicio" && perfil.mfa.ativo && (
        <form className={styles.form} onSubmit={(event) => event.preventDefault()}>
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
            Ativa desde {data(perfil.mfa.ativadoEm)}. Códigos de recuperação gerados em {data(perfil.mfa.codigosGeradosEm)}.
          </p>
          <div className={styles.formRow}>
            <label>Senha atual<input type="password" autoComplete="current-password" value={senha} onChange={(event) => setSenha(event.target.value)} /></label>
            <label>Código do autenticador<input inputMode="numeric" autoComplete="one-time-code" maxLength={11} value={codigo} onChange={(event) => setCodigo(event.target.value)} /></label>
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.secondaryButton} onClick={regenerar} disabled={enviando || !senha || !codigo}>Gerar novos códigos de recuperação</button>
            {!mfa.obrigatorio && <button type="button" className={styles.dangerButton} onClick={desativar} disabled={enviando || !senha || !codigo}>Desativar 2FA</button>}
          </div>
        </form>
      )}
    </section>
  );
}

function Sessoes() {
  const navigate = useNavigate();
  const [estado, setEstado] = useState({ carregando: true, sessoes: [], erro: "" });
  const [feedback, setFeedback] = useState(null);

  const carregar = useCallback(() => api.get("/conta/sessoes")
    .then(({ data: resposta }) => setEstado({ carregando: false, sessoes: resposta.sessoes, erro: "" }))
    .catch((error) => setEstado({ carregando: false, sessoes: [], erro: apiMessage(error, "Não foi possível carregar as sessões.") })), []);

  useEffect(() => { carregar(); }, [carregar]);

  const encerrar = async (sessao) => {
    try {
      await api.delete(`/conta/sessoes/${sessao._id}`);
      if (sessao.atual) { clearAuthSession(); navigate("/login", { replace: true }); return; }
      setFeedback({ type: "success", message: "Sessão encerrada." });
      carregar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível encerrar.") });
    }
  };

  const encerrarOutras = async () => {
    try {
      const { data: resposta } = await api.post("/conta/sessoes/encerrar-outras");
      salvarToken(resposta.token);
      setFeedback({ type: "success", message: resposta.message });
      carregar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível encerrar as sessões.") });
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="titulo-sessoes">
      <header>
        <div><h2 id="titulo-sessoes">Sessões e dispositivos</h2><p>Encerre acessos que você não reconhece.</p></div>
        <button type="button" className={styles.secondaryButton} onClick={encerrarOutras}>Encerrar todas as outras</button>
      </header>
      <Feedback valor={feedback} />
      {estado.carregando && <div className={styles.skeleton}><span /><span /></div>}
      {estado.erro && <p className={styles.feedback} data-type="error">{estado.erro}</p>}
      {!estado.carregando && !estado.erro && estado.sessoes.length === 0 && <p className={styles.empty}>Nenhuma sessão registrada. Sessões abertas antes desta atualização não aparecem aqui, mas são encerradas por “Encerrar todas as outras”.</p>}
      <ul className={styles.list}>
        {estado.sessoes.map((sessao) => (
          <li key={sessao._id}>
            <div>
              <strong>{sessao.navegador} · {sessao.sistema}</strong>{" "}
              {sessao.atual && <span className={styles.badge} data-tone="success">Esta sessão</span>}
              {sessao.mfa && <span className={styles.badge} data-tone="info" style={{ marginLeft: 6 }}>2FA</span>}
              <small>Último uso: {data(sessao.ultimoUsoEm)} · Início: {data(sessao.criadaEm)} · IP {sessao.ip || "—"}</small>
            </div>
            <button type="button" className={styles.ghostButton} onClick={() => encerrar(sessao)}>{sessao.atual ? "Sair" : "Encerrar"}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Historico() {
  const [estado, setEstado] = useState({ carregando: true, eventos: [] });
  useEffect(() => {
    api.get("/conta/seguranca/eventos")
      .then(({ data: resposta }) => setEstado({ carregando: false, eventos: resposta.eventos }))
      .catch(() => setEstado({ carregando: false, eventos: [] }));
  }, []);
  return (
    <section className={styles.panel} aria-labelledby="titulo-historico">
      <header><div><h2 id="titulo-historico">Atividades de segurança</h2><p>Últimos 50 eventos da sua conta.</p></div></header>
      {estado.carregando && <div className={styles.skeleton}><span /><span /><span /></div>}
      {!estado.carregando && estado.eventos.length === 0 && <p className={styles.empty}>Nenhuma atividade registrada ainda.</p>}
      <ul className={styles.list}>
        {estado.eventos.map((evento, indice) => (
          <li key={`${evento.em}-${indice}`}>
            <div>
              <strong>{EVENTOS[evento.tipo] || evento.tipo}</strong>
              <small>{data(evento.em)} · {evento.dispositivo || "—"} · IP {evento.ip || "—"}{evento.porAdministrador ? " · pela administração" : ""}</small>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AbaSeguranca({ dados, onAtualizar }) {
  const mfaAtivo = dados.perfil.mfa.ativo;
  return (
    <div className={styles.grid}>
      {dados.mfa.obrigatorio && !mfaAtivo && (
        <p className={`${styles.feedback} ${styles.full}`} data-type="warning" role="alert">
          A verificação em duas etapas é obrigatória para o seu perfil. Ative-a abaixo para continuar usando a Central.
        </p>
      )}
      <DoisFatores dados={dados} onAtualizar={onAtualizar} />
      <AlterarSenha mfaAtivo={mfaAtivo} />
      <AlterarEmail perfil={dados.perfil} mfaAtivo={mfaAtivo} onAtualizar={onAtualizar} />
      <Sessoes />
      <Historico />
    </div>
  );
}

export default AbaSeguranca;
