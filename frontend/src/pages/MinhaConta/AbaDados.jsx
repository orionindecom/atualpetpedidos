import { useState } from "react";
import { Link } from "react-router-dom";
import api from "../../api/axios";
import { apiMessage } from "../../utils/linkToken";
import styles from "./Conta.module.css";

const ROTULOS = {
  nomeResponsavel: "Nome",
  telefone: "Telefone",
  whatsapp: "WhatsApp",
  nomeProfissional: "Nome profissional",
  instagram: "Instagram",
  tiktok: "TikTok",
  cidade: "Cidade",
  estado: "UF",
};

const PERFIS = {
  admin: "Administrador", comercial: "Comercial", vendedor: "Vendedor", marketing: "Marketing",
  logistica: "Logística", cliente: "Distribuidor", groomer: "Groomer",
};

const formatarDocumento = (valor) => {
  const digitos = String(valor || "").replace(/\D/g, "");
  if (digitos.length === 14) return digitos.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (digitos.length === 11) return digitos.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return valor || "—";
};

function AbaDados({ dados, onAtualizar }) {
  const { perfil, camposEditaveis } = dados;
  const [valores, setValores] = useState(() => Object.fromEntries(camposEditaveis.map((campo) => [campo, perfil[campo] || ""])));
  const [salvando, setSalvando] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [reenviando, setReenviando] = useState(false);

  const salvar = async (event) => {
    event.preventDefault();
    const alterados = Object.fromEntries(Object.entries(valores).filter(([campo, valor]) => valor !== (perfil[campo] || "")));
    if (!Object.keys(alterados).length) { setFeedback({ type: "info", message: "Nenhuma alteração para salvar." }); return; }
    setSalvando(true);
    setFeedback(null);
    try {
      const { data } = await api.patch("/conta/perfil", alterados);
      setFeedback({ type: "success", message: data.message });
      if (alterados.nomeResponsavel) {
        try {
          const usuario = JSON.parse(localStorage.getItem("usuario") || "{}");
          localStorage.setItem("usuario", JSON.stringify({ ...usuario, nomeResponsavel: alterados.nomeResponsavel }));
        } catch { /* armazenamento indisponível */ }
      }
      onAtualizar();
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível salvar.") });
    } finally {
      setSalvando(false);
    }
  };

  const reenviarVerificacao = async () => {
    setReenviando(true);
    try {
      const { data } = await api.post("/conta/email/verificacao");
      setFeedback({ type: "success", message: data.message });
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível enviar agora.") });
    } finally {
      setReenviando(false);
    }
  };

  return (
    <div className={styles.grid}>
      <section className={styles.panel} aria-labelledby="titulo-cadastro">
        <header>
          <div>
            <h2 id="titulo-cadastro">Informações cadastrais</h2>
            <p>Dados comerciais, vínculos e permissões são mantidos pela Atual Pet.</p>
          </div>
        </header>
        <dl className={styles.dl}>
          <dt>Perfil</dt><dd>{PERFIS[perfil.tipo] || perfil.tipo}</dd>
          <dt>E-mail</dt>
          <dd>
            {perfil.email}{" "}
            <span className={styles.badge} data-tone={perfil.emailVerificado ? "success" : "warning"}>
              {perfil.emailVerificado ? "Verificado" : "Não verificado"}
            </span>
          </dd>
          {perfil.razaoSocial && <><dt>Razão social</dt><dd>{perfil.razaoSocial}</dd></>}
          {perfil.nomeFantasia && <><dt>Nome fantasia</dt><dd>{perfil.nomeFantasia}</dd></>}
          {perfil.cnpj && <><dt>CPF/CNPJ</dt><dd>{formatarDocumento(perfil.cnpj)}</dd></>}
          <dt>Cliente desde</dt><dd>{perfil.createdAt ? new Date(perfil.createdAt).toLocaleDateString("pt-BR") : "—"}</dd>
        </dl>
        {!perfil.emailVerificado && (
          <div className={styles.actions} style={{ marginTop: 16 }}>
            <button type="button" className={styles.secondaryButton} onClick={reenviarVerificacao} disabled={reenviando}>
              {reenviando ? "Enviando..." : "Enviar link de verificação"}
            </button>
          </div>
        )}
        <p style={{ margin: "16px 0 0", fontSize: 13, color: "var(--text-muted)" }}>
          Algum dado comercial está errado? Abra uma <Link to="/minha-conta?aba=privacidade">solicitação de correção</Link>. Para trocar o e-mail de acesso, use a aba <Link to="/minha-conta?aba=seguranca">Segurança</Link>.
        </p>
      </section>

      <section className={styles.panel} aria-labelledby="titulo-editar">
        <header>
          <div>
            <h2 id="titulo-editar">Dados que você pode alterar</h2>
            <p>As alterações ficam registradas no histórico de segurança.</p>
          </div>
        </header>
        {feedback && <p className={styles.feedback} data-type={feedback.type} role="status">{feedback.message}</p>}
        <form className={styles.form} onSubmit={salvar}>
          {camposEditaveis.map((campo) => (
            <label key={campo}>
              {ROTULOS[campo] || campo}
              <input
                value={valores[campo]}
                maxLength={campo === "estado" ? 2 : 120}
                autoComplete={campo === "nomeResponsavel" ? "name" : campo === "telefone" || campo === "whatsapp" ? "tel" : "off"}
                inputMode={campo === "telefone" || campo === "whatsapp" ? "tel" : undefined}
                required={campo === "nomeResponsavel"}
                onChange={(event) => setValores((atual) => ({ ...atual, [campo]: event.target.value }))}
              />
            </label>
          ))}
          <div className={styles.actions}>
            <button type="submit" className={styles.primaryButton} disabled={salvando}>{salvando ? "Salvando..." : "Salvar alterações"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

export default AbaDados;
