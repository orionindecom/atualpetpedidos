const EVENT = "atualpet:pedidos-atualizados";
const STORAGE_KEY = "atualpet:pedidos-atualizados";

export function notifyProductionDemandUpdate(config, browser = window) {
  if (!["post", "put", "patch", "delete"].includes(config?.method?.toLowerCase())) return;
  if (!/^\/(?:logistica\/)?pedidos(?:\/|$)/.test(config.url || "")) return;
  browser.dispatchEvent(new Event(EVENT));
  try {
    // Apenas um sinal; nenhum dado do pedido é compartilhado entre abas.
    browser.localStorage.setItem(STORAGE_KEY, `${Date.now()}-${Math.random()}`);
  } catch { /* A atualização periódica continua se o armazenamento estiver indisponível. */ }
}

// Pausa global das atualizações automáticas após HTTP 429. Ações do usuário
// (salvar, abrir, recarregar) continuam funcionando; só as consultas de fundo param.
const PAUSA_PADRAO_SEGUNDOS = 60;
const PAUSA_MAXIMA_SEGUNDOS = 15 * 60;
let automaticPausedUntil = 0;

export function pauseAutomaticRefresh(retryAfterSeconds, now = Date.now()) {
  const seconds = Number(retryAfterSeconds);
  const pause = Number.isFinite(seconds) && seconds > 0
    ? Math.min(seconds, PAUSA_MAXIMA_SEGUNDOS)
    : PAUSA_PADRAO_SEGUNDOS;
  automaticPausedUntil = Math.max(automaticPausedUntil, now + pause * 1000);
  return automaticPausedUntil;
}

export const automaticRefreshPaused = (now = Date.now()) => now < automaticPausedUntil;
export const resetAutomaticRefreshPause = () => { automaticPausedUntil = 0; };

const isThenable = (value) => value && typeof value.then === "function";

/**
 * Revalida uma tela sem sobrecarregar o servidor:
 * - alteração feita nesta ou em outra aba: atualiza na hora;
 * - intervalo: só com a aba visível; com a janela sem foco, a frequência cai pela metade;
 * - voltar para a aba: uma consulta (visibilitychange + focus contam como uma);
 * - se `refresh` devolve uma Promise, não dispara outra enquanto a anterior está
 *   em andamento (uma alteração local agenda uma única consulta ao final);
 * - após HTTP 429, as consultas automáticas aguardam o Retry-After.
 */
export function subscribeProductionDemandUpdates(refresh, browser = window, { intervalMs = 15000 } = {}) {
  let inFlight = false;
  let trailing = false;
  let lastRun = 0;
  let disposed = false;

  const run = () => {
    if (disposed) return;
    if (inFlight) {
      trailing = true;
      return;
    }
    lastRun = Date.now();
    const result = refresh();
    if (!isThenable(result)) return;
    inFlight = true;
    const settle = () => {
      inFlight = false;
      if (trailing && !disposed) {
        trailing = false;
        run();
      }
    };
    result.then(settle, settle);
  };

  const visible = () => browser.document.visibilityState !== "hidden";
  const automatic = () => {
    if (!visible() || automaticRefreshPaused() || inFlight) return;
    run();
  };
  // Alterações de pedidos sempre atualizam (respeitando apenas a aba oculta).
  const onChange = () => {
    if (visible()) run();
  };
  const onStorage = (event) => {
    if (event.key === STORAGE_KEY) onChange();
  };
  let skipFocusUntil = 0;
  const onVisibility = () => {
    if (!visible()) return;
    skipFocusUntil = Date.now() + 1000;
    automatic();
  };
  const onFocus = () => {
    if (Date.now() < skipFocusUntil) return;
    automatic();
  };
  const onInterval = () => {
    const unfocused = typeof browser.document.hasFocus === "function" && !browser.document.hasFocus();
    if (unfocused && Date.now() - lastRun < intervalMs * 2 - 1000) return;
    automatic();
  };

  browser.addEventListener(EVENT, onChange);
  browser.addEventListener("storage", onStorage);
  browser.addEventListener("focus", onFocus);
  browser.document.addEventListener("visibilitychange", onVisibility);
  // Alterações feitas em outros dispositivos também chegam à página aberta.
  const timer = intervalMs > 0 ? browser.setInterval(onInterval, intervalMs) : null;
  return () => {
    disposed = true;
    if (timer !== null) browser.clearInterval(timer);
    browser.removeEventListener(EVENT, onChange);
    browser.removeEventListener("storage", onStorage);
    browser.removeEventListener("focus", onFocus);
    browser.document.removeEventListener("visibilitychange", onVisibility);
  };
}

// Intervalos das telas com atualização automática (aba visível e janela em foco).
export const REFRESH_INTERVALS = Object.freeze({
  necessidadeProducao: 30000,
  logisticaDashboard: 60000,
  logisticaPedidos: 60000,
  adminPedidos: 60000,
  painelVendas: 120000,
});

// Mesmo mecanismo para listas de pedidos: outra aba, outro dispositivo ou
// outro perfil (ex.: distribuidor confirmando o recebimento) atualiza a tela.
export const subscribeOrderUpdates = (refresh, { intervalMs = 60000, browser = window } = {}) => (
  subscribeProductionDemandUpdates(refresh, browser, { intervalMs })
);

// Aplica somente a resposta da consulta mais recente: revalidações que se
// sobrepõem (foco, intervalo, outra aba) não sobrescrevem dados novos com antigos.
export function createLatestRequestGuard() {
  let latest = 0;
  return {
    next() {
      latest += 1;
      const id = latest;
      return () => id === latest;
    },
    invalidate() { latest += 1; },
  };
}
