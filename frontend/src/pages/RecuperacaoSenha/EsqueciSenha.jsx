import { useState } from "react";
import publicApi from "../../api/publicApi";
import AuthShell from "../../components/AuthShell/AuthShell";
import form from "../Login/Login.module.css";
import shell from "../../components/AuthShell/AuthShell.module.css";
import { apiMessage } from "../../utils/linkToken";

function EsqueciSenha() {
  const [email, setEmail] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  const enviar = async (event) => {
    event.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setErro("");
    try {
      const { data } = await publicApi.post("/auth/senha/esqueci", { email });
      setMensagem(data.message);
    } catch (error) {
      setErro(apiMessage(error, "Não foi possível enviar agora. Tente novamente em alguns minutos."));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <AuthShell title="Esqueci minha senha" subtitle="Informe o e-mail de acesso. Se houver uma conta ativa, enviaremos um link para criar uma nova senha.">
      {mensagem ? (
        <>
          <p className={shell.success} role="status">{mensagem}</p>
          <p className={shell.hint}>O link vale por 30 minutos. Confira também a caixa de spam. Se não receber, fale com a equipe da Atual Pet.</p>
        </>
      ) : (
        <form className={form.form} onSubmit={enviar} noValidate={false}>
          <label>
            E-mail
            <input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="seuemail@empresa.com" />
          </label>
          {erro && <p className={form.formError} role="alert">{erro}</p>}
          <button type="submit" disabled={enviando}>{enviando ? "Enviando..." : "Enviar link"}</button>
        </form>
      )}
    </AuthShell>
  );
}

export default EsqueciSenha;
