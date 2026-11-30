import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../../api/axios";
import styles from "./Login.module.css";
import logo from "../../assets/logo-atualpet-white.png";
import AuthMascots from "../../components/AuthMascots/AuthMascots";
import mascotStyles from "../../components/AuthMascots/AuthMascots.module.css";
import AuthInstitutionalArt from "../../components/AuthInstitutionalArt/AuthInstitutionalArt";
import shell from "../../components/AuthShell/AuthShell.module.css";
import { useFeedback } from "../../components/Feedback/feedbackContext";
import { classifyLoginError } from "../../utils/accessFeedback";
import { destinoDaPendencia } from "../../utils/pendencias";

const homeByRole = {
  admin: "/admin",
  comercial: "/vendas",
  vendedor: "/vendas",
  marketing: "/marketing",
  logistica: "/logistica",
  cliente: "/conta",
  groomer: "/groomer",
};

function Login() {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [entrando, setEntrando] = useState(false);
  const [erroLogin, setErroLogin] = useState("");
  // Segunda etapa (2FA): o desafio é temporário e não dá acesso à Central.
  const [desafio, setDesafio] = useState("");
  const [codigo, setCodigo] = useState("");
  const [usarRecuperacao, setUsarRecuperacao] = useState(false);
  const { dialog } = useFeedback();

  const navigate = useNavigate();

  const concluir = (data) => {
    localStorage.setItem("token", data.token);
    localStorage.setItem("usuario", JSON.stringify(data.usuario));
    navigate(destinoDaPendencia(data.pendencia, "/") || homeByRole[data.usuario.tipo] || "/login");
  };

  const fazerLogin = async (e) => {
    e.preventDefault();
    if (entrando) return;
    setErroLogin("");
    setEntrando(true);

    try {
      const response = await api.post("/auth/login", {
        email,
        senha,
      });

      if (response.data.mfaObrigatorio) {
        setDesafio(response.data.desafio);
        setSenha("");
        setEntrando(false);
        return;
      }

      localStorage.setItem("token", response.data.token);
      localStorage.setItem("usuario", JSON.stringify(response.data.usuario));
      const pendencia = destinoDaPendencia(response.data.pendencia, "/");
      if (pendencia) {
        navigate(pendencia);
        return;
      }
      navigate(homeByRole[response.data.usuario.tipo] || "/login");
    } catch (error) {
      setEntrando(false);
      const acesso = classifyLoginError(error);
      if (acesso.dialog) {
        dialog.alert(acesso.dialog);
        return;
      }
      setErroLogin(acesso.message);
    }
  };

  const confirmarCodigo = async (e) => {
    e.preventDefault();
    if (entrando) return;
    setErroLogin("");
    setEntrando(true);
    try {
      const response = await api.post("/auth/login/2fa", { desafio, codigo });
      concluir(response.data);
    } catch (error) {
      setEntrando(false);
      if (error.response?.data?.code === "DESAFIO_EXPIRADO") {
        setDesafio("");
        setCodigo("");
      }
      setErroLogin(error.response?.data?.message || "Não foi possível verificar o código.");
    }
  };

  return (
    <div className={styles.page}>
      <AuthInstitutionalArt />

      <section className={styles.loginArea}>
        <div className={styles.mobileIntro}>
          <img src={logo} alt="AtualPet" />
          <strong>AtualPet</strong>
          <span>Central Comercial</span>
        </div>

        <div className={`${mascotStyles.visual} ${styles.formVisual}`}>
          <AuthMascots />

          <div className={styles.card}>
            <div className={styles.mobileCardHeader}>
              <h1>Bem-vindo 👋</h1>
              <p>Acesse sua conta para continuar.</p>
            </div>

            {desafio ? (
              <>
                <h2>Verificação em duas etapas</h2>
                <p>{usarRecuperacao ? "Digite um dos seus códigos de recuperação." : "Digite o código de 6 dígitos do aplicativo autenticador."}</p>
                <form className={styles.form} onSubmit={confirmarCodigo}>
                  <label>
                    {usarRecuperacao ? "Código de recuperação" : "Código"}
                    <input
                      className={usarRecuperacao ? undefined : shell.codeInput}
                      inputMode={usarRecuperacao ? "text" : "numeric"}
                      autoComplete="one-time-code"
                      autoFocus
                      required
                      maxLength={usarRecuperacao ? 11 : 6}
                      value={codigo}
                      onChange={(event) => { setCodigo(usarRecuperacao ? event.target.value : event.target.value.replace(/\D/g, "")); setErroLogin(""); }}
                    />
                  </label>
                  {erroLogin && <p className={styles.formError} role="alert">{erroLogin}</p>}
                  <button type="submit" disabled={entrando}>{entrando ? "Verificando..." : "Verificar e entrar"}</button>
                </form>
                <div className={styles.footer}>
                  <button type="button" className={shell.textButton} onClick={() => { setUsarRecuperacao((valor) => !valor); setCodigo(""); }}>
                    {usarRecuperacao ? "Usar o aplicativo autenticador" : "Perdi o celular: usar código de recuperação"}
                  </button>
                  <button type="button" className={shell.textButton} onClick={() => { setDesafio(""); setCodigo(""); setErroLogin(""); }}>Voltar</button>
                </div>
              </>
            ) : (
              <>
                <h2>Entrar</h2>
                <p>Acesse sua conta para continuar.</p>

                <form className={styles.form} onSubmit={fazerLogin}>
                  <label>
                    E-mail
                    <input
                      type="email"
                      placeholder="seuemail@empresa.com"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => { setEmail(e.target.value); setErroLogin(""); }}
                      required
                    />
                  </label>

                  <label>
                    Senha
                    <input
                      type="password"
                      placeholder="Digite sua senha"
                      autoComplete="current-password"
                      value={senha}
                      onChange={(e) => { setSenha(e.target.value); setErroLogin(""); }}
                      required
                    />
                  </label>

                  <Link to="/esqueci-senha" className={shell.inlineLink}>Esqueci minha senha</Link>

                  {erroLogin && <p className={styles.formError} role="alert">{erroLogin}</p>}

                  <button type="submit" disabled={entrando}>{entrando ? "Entrando..." : "Entrar na Central"}</button>
                </form>

                <div className={styles.footer}>
                  <span>Ainda não tem acesso?</span>
                  <span className={styles.mobileFooterText}>
                    Ainda não possui cadastro?
                  </span>
                  <Link to="/cadastro">Solicitar cadastro</Link>
                </div>
              </>
            )}
            <nav className={shell.legalLinks} aria-label="Documentos e privacidade">
              <Link to="/termos-de-uso">Termos de Uso</Link>
              <Link to="/politica-de-privacidade">Privacidade</Link>
              <Link to="/privacidade">Seus dados (LGPD)</Link>
            </nav>
          </div>
        </div>
      </section>
    </div>
  );
}

export default Login;
