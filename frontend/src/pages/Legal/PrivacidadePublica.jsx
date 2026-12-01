import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import publicApi from "../../api/publicApi";
import { PrivacyPreferencesPanel } from "../../components/PrivacyNotice/PrivacyNotice";
import { apiMessage } from "../../utils/linkToken";
import LegalLayout from "./LegalLayout";
import styles from "./Legal.module.css";

const RELACOES = [
  { valor: "participante_campanha", rotulo: "Participante do Natal Premiado (pet shop)" },
  { valor: "usuario", rotulo: "Usuário da Central (sem acesso à conta)" },
  { valor: "pet_shop", rotulo: "Responsável por pet shop" },
  { valor: "representante", rotulo: "Representante legal do titular" },
  { valor: "outro", rotulo: "Outro" },
];

const vazio = { nome: "", email: "", relacao: "participante_campanha", categoria: "acesso", descricao: "", website: "" };

// Canal público do titular: não exige conta. A solicitação só é aberta após a
// confirmação do e-mail (identificação segura do solicitante).
function PrivacidadePublica() {
  const [canal, setCanal] = useState({ categorias: [], emailContato: null });
  const [dados, setDados] = useState(vazio);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState(null);

  useEffect(() => {
    publicApi.get("/public/privacidade/canal").then(({ data }) => setCanal(data)).catch(() => {});
  }, []);

  const alterar = (campo) => (event) => setDados((atual) => ({ ...atual, [campo]: event.target.value }));

  const enviar = async (event) => {
    event.preventDefault();
    setEnviando(true);
    setResultado(null);
    try {
      const { data } = await publicApi.post("/public/privacidade/solicitacoes", dados);
      setResultado({ ok: true, mensagem: data.message });
      setDados(vazio);
    } catch (error) {
      setResultado({ ok: false, mensagem: apiMessage(error, "Não foi possível enviar agora. Tente novamente mais tarde.") });
    } finally {
      setEnviando(false);
    }
  };

  const aside = (
    <>
      <h2>Atalhos</h2>
      <ul>
        <li><Link to="/politica-de-privacidade">Política de Privacidade</Link></li>
        <li><Link to="/politica-de-cookies">Política de Cookies</Link></li>
        <li><Link to="/termos-de-uso">Termos de Uso</Link></li>
        <li><Link to="/natal-2026/aviso-de-privacidade">Aviso da campanha Natal Premiado</Link></li>
      </ul>
      <h2 style={{ marginTop: 18 }}>Tem conta na Central?</h2>
      <p>Entre e use <strong>Minha conta › Privacidade</strong>: o download dos seus dados é imediato.</p>
      {canal.emailContato && (
        <>
          <h2 style={{ marginTop: 18 }}>E-mail do canal</h2>
          <p><a href={`mailto:${canal.emailContato}`}>{canal.emailContato}</a></p>
        </>
      )}
    </>
  );

  return (
    <LegalLayout
      eyebrow="LGPD"
      title="Privacidade e seus dados"
      description="Exerça os seus direitos de titular de dados pessoais (Lei nº 13.709/2018), mesmo sem conta na Central."
      aside={aside}
    >
      <section className={styles.section} aria-labelledby="titulo-solicitacao">
        <h2 id="titulo-solicitacao">Fazer uma solicitação</h2>
        <p>Enviaremos um link para o e-mail informado. A solicitação é registrada e o prazo começa a contar após a confirmação. Não envie documentos ou dados sensíveis neste formulário.</p>
        {resultado && <p className={resultado.ok ? styles.success : styles.error} role={resultado.ok ? "status" : "alert"}>{resultado.mensagem}</p>}
        <form className={styles.form} onSubmit={enviar}>
          <div className={styles.formGrid}>
            <label>
              Nome completo
              <input required minLength={2} maxLength={120} autoComplete="name" value={dados.nome} onChange={alterar("nome")} />
            </label>
            <label>
              E-mail
              <input type="email" required maxLength={254} autoComplete="email" value={dados.email} onChange={alterar("email")} />
            </label>
            <label>
              Sua relação com a Atual Pet
              <select value={dados.relacao} onChange={alterar("relacao")}>
                {RELACOES.map((item) => <option key={item.valor} value={item.valor}>{item.rotulo}</option>)}
              </select>
            </label>
            <label>
              Tipo de solicitação
              <select value={dados.categoria} onChange={alterar("categoria")}>
                {(canal.categorias.length ? canal.categorias : [{ categoria: "acesso", rotulo: "Acesso aos dados pessoais" }]).map((item) => (
                  <option key={item.categoria} value={item.categoria}>{item.rotulo}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Descreva o pedido
            <textarea required minLength={10} maxLength={4000} value={dados.descricao} onChange={alterar("descricao")} aria-describedby="descricao-dica" />
            <small id="descricao-dica">Informe, se possível, o nome do pet shop ou da empresa e o período relacionado.</small>
          </label>
          <div className={styles.honeypot} aria-hidden="true">
            <label>Não preencha<input tabIndex={-1} autoComplete="off" value={dados.website} onChange={alterar("website")} /></label>
          </div>
          <button type="submit" className={styles.primaryButton} disabled={enviando}>{enviando ? "Enviando..." : "Enviar solicitação"}</button>
        </form>
      </section>

      <section className={styles.section} id="preferencias" aria-labelledby="titulo-preferencias">
        <h2 id="titulo-preferencias">Preferências de privacidade neste navegador</h2>
        <p>Escolha se os vídeos de treinamento hospedados no YouTube podem ser carregados.</p>
        <PrivacyPreferencesPanel />
      </section>
    </LegalLayout>
  );
}

export default PrivacidadePublica;
