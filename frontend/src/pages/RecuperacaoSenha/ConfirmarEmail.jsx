import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import publicApi from "../../api/publicApi";
import AuthShell from "../../components/AuthShell/AuthShell";
import form from "../Login/Login.module.css";
import shell from "../../components/AuthShell/AuthShell.module.css";
import { apiMessage, readTokenFromLocation } from "../../utils/linkToken";
import { clearAuthSession } from "../../utils/authSession";

// Confirmações por link de e-mail. A ação só ocorre ao clicar no botão,
// para que verificadores automáticos de links não consumam o token.
const ACOES = {
  verificar: {
    titulo: "Confirmar e-mail",
    texto: "Confirme que este endereço de e-mail pertence a você.",
    botao: "Confirmar meu e-mail",
    rota: "/auth/email/verificar",
  },
  novo: {
    titulo: "Confirmar novo e-mail",
    texto: "Confirme o novo endereço de e-mail de acesso à sua conta.",
    botao: "Confirmar novo e-mail",
    rota: "/auth/email/confirmar-alteracao",
    corpo: { acao: "novo" },
  },
  antigo: {
    titulo: "Autorizar alteração de e-mail",
    texto: "Autorize, a partir do endereço atual, a troca do e-mail de acesso da sua conta.",
    botao: "Autorizar alteração",
    rota: "/auth/email/confirmar-alteracao",
    corpo: { acao: "antigo" },
  },
  cancelar: {
    titulo: "Cancelar alteração de e-mail",
    texto: "Se você não pediu a troca do e-mail de acesso, cancele agora. Depois, troque sua senha.",
    botao: "Cancelar a alteração",
    rota: "/auth/email/cancelar-alteracao",
  },
};

function ConfirmarEmail() {
  const [params] = useSearchParams();
  const acao = ACOES[params.get("acao")] ? params.get("acao") : "verificar";
  const config = ACOES[acao];
  const [token] = useState(() => readTokenFromLocation());
  const [resultado, setResultado] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const confirmar = async () => {
    setEnviando(true);
    try {
      const { data } = await publicApi.post(config.rota, { ...(config.corpo || {}), token });
      if (data.concluida) clearAuthSession();
      setResultado({ ok: true, mensagem: data.message });
    } catch (error) {
      setResultado({ ok: false, mensagem: apiMessage(error, "Não foi possível concluir. O link pode ter expirado.") });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <AuthShell title={config.titulo} subtitle={resultado ? undefined : config.texto} footer={<Link to="/login">Ir para o login</Link>}>
      {!token && !resultado && <p className={shell.info} role="alert">Link incompleto ou inválido. Abra o link diretamente do e-mail recebido.</p>}
      {resultado && <p className={resultado.ok ? shell.success : shell.info} role="status">{resultado.mensagem}</p>}
      {token && !resultado && (
        <div className={form.form}>
          <button type="button" onClick={confirmar} disabled={enviando}>{enviando ? "Confirmando..." : config.botao}</button>
        </div>
      )}
    </AuthShell>
  );
}

export default ConfirmarEmail;
