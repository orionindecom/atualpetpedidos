import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import publicApi from "../../api/publicApi";
import AuthShell from "../../components/AuthShell/AuthShell";
import form from "../Login/Login.module.css";
import shell from "../../components/AuthShell/AuthShell.module.css";
import { apiMessage, readTokenFromLocation } from "../../utils/linkToken";
import { clearAuthSession } from "../../utils/authSession";
import { PASSWORD_MIN } from "../../utils/passwordPolicy";

const TAMANHO_MINIMO = PASSWORD_MIN;

function RedefinirSenha() {
  const [token] = useState(() => readTokenFromLocation());
  const [situacao, setSituacao] = useState(token ? "validando" : "invalido");
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (!token) return undefined;
    let ativo = true;
    // Validação sem consumo: o link só é usado ao enviar a nova senha.
    publicApi.post("/auth/senha/validar-token", { token })
      .then(() => { if (ativo) setSituacao("pronto"); })
      .catch(() => { if (ativo) setSituacao("invalido"); });
    return () => { ativo = false; };
  }, [token]);

  const enviar = async (event) => {
    event.preventDefault();
    setErro("");
    if ([...senha].length < TAMANHO_MINIMO) { setErro(`Use pelo menos ${TAMANHO_MINIMO} caracteres.`); return; }
    if (senha !== confirmacao) { setErro("A confirmação não confere com a nova senha."); return; }
    setEnviando(true);
    try {
      await publicApi.post("/auth/senha/redefinir", { token, novaSenha: senha, confirmacaoSenha: confirmacao });
      clearAuthSession();
      setSituacao("concluido");
    } catch (error) {
      if (error.response?.data?.code === "TOKEN_INVALIDO") setSituacao("invalido");
      setErro(apiMessage(error, "Não foi possível redefinir a senha."));
    } finally {
      setEnviando(false);
    }
  };

  if (situacao === "concluido") {
    return (
      <AuthShell title="Senha redefinida" footer={<Link to="/login">Entrar com a nova senha</Link>}>
        <p className={shell.success} role="status">Sua senha foi alterada e as sessões anteriores foram encerradas. Entre novamente com a nova senha.</p>
      </AuthShell>
    );
  }

  if (situacao === "invalido") {
    return (
      <AuthShell title="Link inválido ou expirado" footer={<Link to="/esqueci-senha">Pedir um novo link</Link>}>
        <p className={shell.info} role="alert">Este link de redefinição não é mais válido. Ele expira em 30 minutos, só pode ser usado uma vez e deixa de valer quando um novo link é pedido.</p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Criar nova senha" subtitle="Use uma frase longa e fácil de lembrar. Não é preciso misturar símbolos.">
      {situacao === "validando" ? (
        <p className={shell.info} role="status">Verificando o link...</p>
      ) : (
        <form className={form.form} onSubmit={enviar}>
          <label>
            Nova senha
            <input type={mostrar ? "text" : "password"} autoComplete="new-password" required minLength={TAMANHO_MINIMO} value={senha} onChange={(event) => setSenha(event.target.value)} aria-describedby="senha-dica" />
          </label>
          <p id="senha-dica" className={shell.hint}>Mínimo de {TAMANHO_MINIMO} caracteres. Senhas comuns ou com seu nome e e-mail são recusadas.</p>
          <label>
            Confirmar nova senha
            <input type={mostrar ? "text" : "password"} autoComplete="new-password" required value={confirmacao} onChange={(event) => setConfirmacao(event.target.value)} />
          </label>
          <button type="button" className={shell.textButton} onClick={() => setMostrar((valor) => !valor)} aria-pressed={mostrar}>
            {mostrar ? "Ocultar senhas" : "Mostrar senhas"}
          </button>
          {erro && <p className={form.formError} role="alert">{erro}</p>}
          <button type="submit" disabled={enviando}>{enviando ? "Salvando..." : "Salvar nova senha"}</button>
        </form>
      )}
    </AuthShell>
  );
}

export default RedefinirSenha;
