import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import YouTubePlayer from "./YouTubePlayer";
import { getPlayerKind } from "../../utils/training";
import {
  hasEmbeddedContentConsent,
  onPrivacyPreferencesChange,
  savePrivacyPreferences,
} from "../../utils/privacyPreferences";
import { registerConsent } from "../PrivacyNotice/privacyConsentApi";
import styles from "./VideoPlayer.module.css";

function UnsupportedVideoProvider() {
  return (
    <div className={styles.unsupported} role="alert">
      Este provedor de vídeo ainda não é compatível com o portal.
    </div>
  );
}

// Bloqueio prévio: o script do YouTube só é carregado após autorização,
// porque o player grava cookies e coleta dados do Google.
function YouTubeConsentGate({ onAllowOnce }) {
  const allowAlways = () => {
    savePrivacyPreferences(true);
    registerConsent(true, "player");
  };
  return (
    <div className={styles.consentGate} role="region" aria-label="Autorização para carregar vídeo">
      <strong>Vídeo hospedado no YouTube</strong>
      <p>
        Para assistir, o vídeo é carregado do YouTube (Google), que pode gravar cookies e coletar dados de uso.
        Saiba mais na <Link to="/politica-de-cookies">Política de Cookies</Link>.
      </p>
      <div className={styles.consentActions}>
        <button type="button" onClick={onAllowOnce}>Carregar este vídeo</button>
        <button type="button" onClick={allowAlways}>Sempre carregar vídeos do YouTube</button>
      </div>
    </div>
  );
}

function VideoPlayer({ provider, ...props }) {
  const [consented, setConsented] = useState(() => hasEmbeddedContentConsent());
  const [allowedOnce, setAllowedOnce] = useState(false);

  useEffect(() => onPrivacyPreferencesChange((value) => setConsented(value?.conteudoIncorporado === true)), []);

  if (getPlayerKind(provider) === "youtube") {
    if (!consented && !allowedOnce) return <YouTubeConsentGate onAllowOnce={() => setAllowedOnce(true)} />;
    return <YouTubePlayer {...props} />;
  }

  return <UnsupportedVideoProvider />;
}

export default VideoPlayer;
