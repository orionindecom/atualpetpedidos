import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  onPrivacyPreferencesChange,
  readPrivacyPreferences,
  savePrivacyPreferences,
} from "../../utils/privacyPreferences";
import { registerConsent } from "./privacyConsentApi";
import styles from "./PrivacyNotice.module.css";

// Aviso de privacidade (não é decorativo): a Central só usa armazenamento
// necessário; o único item opcional é o player do YouTube, bloqueado até a escolha.
// "Aceitar" e "Recusar" têm o mesmo destaque.
const ROTAS_SEM_AVISO = ["/atualizacao-termos"];
// Formulário público da campanha não tem conteúdo opcional: sem aviso sobre o envio.
const PREFIXOS_SEM_AVISO = ["/natal-2026/participar"];

export function PrivacyPreferencesPanel({ onSaved, compact = false }) {
  const [current, setCurrent] = useState(() => readPrivacyPreferences());
  const [youtube, setYoutube] = useState(() => readPrivacyPreferences()?.conteudoIncorporado === true);

  useEffect(() => onPrivacyPreferencesChange((value) => {
    setCurrent(value);
    setYoutube(value?.conteudoIncorporado === true);
  }), []);

  const save = (value, origem) => {
    savePrivacyPreferences(value);
    registerConsent(value, origem);
    onSaved?.(value);
  };

  return (
    <div className={compact ? styles.panelCompact : styles.panel}>
      <fieldset className={styles.categories}>
        <legend>Categorias</legend>
        <label className={styles.category}>
          <input type="checkbox" checked disabled aria-describedby="privacidade-necessarios" />
          <span>
            <strong>Necessários (sempre ativos)</strong>
            <small id="privacidade-necessarios">Sessão de acesso, perfil e preferências de navegação guardados no seu navegador. Sem eles a Central não funciona.</small>
          </span>
        </label>
        <label className={styles.category}>
          <input type="checkbox" checked={youtube} onChange={(event) => setYoutube(event.target.checked)} aria-describedby="privacidade-youtube" />
          <span>
            <strong>Vídeos do YouTube (opcional)</strong>
            <small id="privacidade-youtube">Carrega os vídeos dos treinamentos. O YouTube (Google) pode gravar cookies e coletar dados de uso.</small>
          </span>
        </label>
      </fieldset>
      <div className={styles.actions}>
        <button type="button" onClick={() => save(youtube, "minha_conta")}>Salvar escolha</button>
      </div>
      {current && (
        <p className={styles.meta}>
          Escolha atual: vídeos do YouTube {current.conteudoIncorporado ? "autorizados" : "bloqueados"}
          {current.em ? ` desde ${new Date(current.em).toLocaleString("pt-BR")}` : ""}.
        </p>
      )}
    </div>
  );
}

function PrivacyNotice() {
  const { pathname } = useLocation();
  const [decided, setDecided] = useState(() => Boolean(readPrivacyPreferences()));
  const [customizing, setCustomizing] = useState(false);

  useEffect(() => onPrivacyPreferencesChange((value) => setDecided(Boolean(value))), []);

  if (decided || ROTAS_SEM_AVISO.includes(pathname) || PREFIXOS_SEM_AVISO.some((prefixo) => pathname.startsWith(prefixo))) return null;

  const choose = (value) => {
    savePrivacyPreferences(value);
    registerConsent(value, "banner");
  };

  return (
    <section className={styles.banner} role="region" aria-label="Aviso de privacidade" aria-live="polite">
      <div className={styles.copy}>
        <strong>Sua privacidade</strong>
        <p>
          A Central não usa cookies de publicidade nem ferramentas de análise. Guardamos no navegador apenas o necessário para o acesso.
          Os vídeos dos treinamentos vêm do YouTube e só carregam com a sua autorização.{" "}
          <Link to="/politica-de-cookies">Política de Cookies</Link> · <Link to="/politica-de-privacidade">Política de Privacidade</Link>
        </p>
      </div>
      {customizing ? (
        <PrivacyPreferencesPanel compact onSaved={() => setCustomizing(false)} />
      ) : (
        <div className={styles.bannerActions}>
          <button type="button" onClick={() => choose(true)}>Aceitar vídeos do YouTube</button>
          <button type="button" onClick={() => choose(false)}>Recusar opcionais</button>
          <button type="button" className={styles.linkButton} onClick={() => setCustomizing(true)}>Personalizar</button>
        </div>
      )}
    </section>
  );
}

export default PrivacyNotice;
