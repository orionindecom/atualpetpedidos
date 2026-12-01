// Preferências de privacidade do navegador (conteúdo de terceiros opcional).
// Hoje a única categoria opcional é o player do YouTube nos treinamentos.
// A escolha fica no Local Storage e, com sessão ativa, também é registrada no backend.

export const PRIVACY_STORAGE_KEY = "atualpet:preferencias-privacidade";
export const PRIVACY_VERSION = "1.0";
const EVENT_NAME = "atualpet:preferencias-privacidade";

export const readPrivacyPreferences = (storage = globalThis.localStorage) => {
  try {
    const value = JSON.parse(storage?.getItem(PRIVACY_STORAGE_KEY) || "null");
    if (!value || value.versao !== PRIVACY_VERSION || typeof value.conteudoIncorporado !== "boolean") return null;
    return value;
  } catch {
    return null;
  }
};

export const hasEmbeddedContentConsent = (storage = globalThis.localStorage) => (
  readPrivacyPreferences(storage)?.conteudoIncorporado === true
);

export const savePrivacyPreferences = (conteudoIncorporado, storage = globalThis.localStorage) => {
  const value = { versao: PRIVACY_VERSION, conteudoIncorporado: Boolean(conteudoIncorporado), em: new Date().toISOString() };
  try {
    storage?.setItem(PRIVACY_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Navegação privada ou armazenamento bloqueado: vale só para esta página.
  }
  globalThis.window?.dispatchEvent?.(new CustomEvent(EVENT_NAME, { detail: value }));
  return value;
};

export const onPrivacyPreferencesChange = (callback) => {
  const handler = (event) => callback(event.detail);
  globalThis.window?.addEventListener?.(EVENT_NAME, handler);
  return () => globalThis.window?.removeEventListener?.(EVENT_NAME, handler);
};
