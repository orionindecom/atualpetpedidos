// Lê o token enviado por e-mail no fragmento (#token=...) da URL.
// O fragmento não é enviado ao servidor nem a terceiros (Referer), e é
// removido da barra de endereços assim que lido. Abrir a página não consome o token.
// O valor fica em memória para leituras repetidas (ex.: StrictMode em desenvolvimento).
let ultimaLeitura = { caminho: "", token: "" };

export const readTokenFromLocation = (location = globalThis.window?.location, history = globalThis.window?.history) => {
  const caminho = `${location?.pathname || ""}${location?.search || ""}`;
  if (!location?.hash) return ultimaLeitura.caminho === caminho ? ultimaLeitura.token : "";
  const bruto = new URLSearchParams(location.hash.slice(1)).get("token") || "";
  const token = /^[A-Za-z0-9_-]{32,128}$/.test(bruto) ? bruto : "";
  ultimaLeitura = { caminho, token };
  try {
    history?.replaceState?.(history.state, "", caminho);
  } catch {
    // Sem suporte ao History API: o token continua apenas no fragmento.
  }
  return token;
};

export const apiMessage = (error, fallback) => error?.response?.data?.message || fallback;
