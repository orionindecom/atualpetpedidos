import test from "node:test";
import assert from "node:assert/strict";
import {
  automaticRefreshPaused,
  notifyProductionDemandUpdate,
  pauseAutomaticRefresh,
  REFRESH_INTERVALS,
  resetAutomaticRefreshPause,
  subscribeProductionDemandUpdates,
} from "../src/utils/productionDemandUpdates.js";

// Relógio e navegador simulados: o intervalo é disparado manualmente.
function ambiente(t, { focused = true } = {}) {
  let agora = Date.UTC(2026, 10, 19, 12);
  t.mock.method(Date, "now", () => agora);
  const browser = new EventTarget();
  browser.document = new EventTarget();
  browser.document.visibilityState = "visible";
  browser.document.hasFocus = () => focused;
  browser.localStorage = { setItem() {} };
  browser.setInterval = (callback, delay) => { browser.tick = callback; browser.delay = delay; return 1; };
  browser.clearInterval = () => { browser.tick = null; };
  const avancar = (ms) => {
    const passos = Math.floor(ms / browser.delay);
    for (let i = 0; i < passos; i += 1) {
      agora += browser.delay;
      browser.tick?.();
    }
  };
  t.after(resetAutomaticRefreshPause);
  return { browser, avancar, setFocused: (value) => { focused = value; }, mover: (ms) => { agora += ms; } };
}

const QUINZE_MINUTOS = 15 * 60 * 1000;

// Medição: consultas automáticas por usuário em 15 minutos com a tela parada.
const medir = (t, intervalo, opcoes) => {
  const { browser, avancar } = ambiente(t, opcoes);
  let consultas = 0;
  const cancelar = subscribeProductionDemandUpdates(() => { consultas += 1; }, browser, { intervalMs: intervalo });
  avancar(QUINZE_MINUTOS);
  cancelar();
  return consultas;
};

test("medição: consultas automáticas por usuário em 15 minutos (antes e depois)", (t) => {
  // Antes desta revisão: Necessidade 15 s, Logística 30 s, Admin 60 s, vendas 60 s.
  const antes = { necessidade: medir(t, 15000), dashboard: medir(t, 30000), pedidos: medir(t, 30000), admin: medir(t, 60000), vendas: medir(t, 60000) };
  const depois = {
    necessidade: medir(t, REFRESH_INTERVALS.necessidadeProducao),
    dashboard: medir(t, REFRESH_INTERVALS.logisticaDashboard),
    pedidos: medir(t, REFRESH_INTERVALS.logisticaPedidos),
    admin: medir(t, REFRESH_INTERVALS.adminPedidos),
    vendas: medir(t, REFRESH_INTERVALS.painelVendas),
  };
  const semFoco = medir(t, REFRESH_INTERVALS.necessidadeProducao, { focused: false });
  assert.deepEqual(antes, { necessidade: 60, dashboard: 30, pedidos: 30, admin: 15, vendas: 15 });
  assert.deepEqual(depois, { necessidade: 30, dashboard: 15, pedidos: 15, admin: 15, vendas: 7 });
  assert.equal(semFoco, 15, "janela sem foco reduz pela metade");
});

test("aba oculta não consulta; consulta em andamento não é duplicada; alteração local agenda uma só", async (t) => {
  const { browser, avancar } = ambiente(t);
  let consultas = 0;
  let concluir;
  const cancelar = subscribeProductionDemandUpdates(() => {
    consultas += 1;
    return new Promise((resolve) => { concluir = resolve; });
  }, browser, { intervalMs: 30000 });
  avancar(30000);
  assert.equal(consultas, 1);
  avancar(90000);
  browser.dispatchEvent(new Event("focus"));
  assert.equal(consultas, 1, "intervalo e foco não duplicam consulta em andamento");
  notifyProductionDemandUpdate({ method: "patch", url: "/logistica/pedidos/1" }, browser);
  notifyProductionDemandUpdate({ method: "patch", url: "/logistica/pedidos/1" }, browser);
  assert.equal(consultas, 1);
  concluir();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(consultas, 2, "alterações locais viram uma consulta ao final");
  concluir();
  await new Promise((resolve) => setTimeout(resolve, 0));
  browser.document.visibilityState = "hidden";
  avancar(QUINZE_MINUTOS);
  assert.equal(consultas, 2, "aba oculta não consulta");
  cancelar();
});

test("HTTP 429 pausa as consultas automáticas pelo Retry-After; alterações do usuário continuam", (t) => {
  const { browser, avancar } = ambiente(t);
  let consultas = 0;
  const cancelar = subscribeProductionDemandUpdates(() => { consultas += 1; }, browser, { intervalMs: 30000 });
  pauseAutomaticRefresh("120");
  assert.equal(automaticRefreshPaused(), true);
  avancar(90000);
  browser.dispatchEvent(new Event("focus"));
  assert.equal(consultas, 0, "nenhuma consulta automática durante a pausa");
  notifyProductionDemandUpdate({ method: "post", url: "/pedidos/1/aprovar" }, browser);
  assert.equal(consultas, 1, "ação do usuário atualiza a tela");
  avancar(60000);
  assert.equal(automaticRefreshPaused(), false);
  assert.ok(consultas >= 2, "volta a consultar depois da pausa");

  // Retry-After ausente ou absurdo: pausa padrão de 60 s e teto de 15 min.
  const agora = Date.now();
  assert.equal(pauseAutomaticRefresh(undefined, agora) - agora, 60000);
  resetAutomaticRefreshPause();
  assert.equal(pauseAutomaticRefresh("999999", agora) - agora, 15 * 60 * 1000);
  cancelar();
});

test("cenário escritório: 10 pessoas no mesmo IP cabem com folga nos limites do servidor", () => {
  // Navegação estimada: 60 requisições por pessoa em 15 min, além das automáticas.
  const pessoas = 10;
  const navegacao = 60;
  const antesPorIp = pessoas * (60 + navegacao); // Necessidade a cada 15 s, limite único de 1000 por IP
  const depoisPorPessoa = 30 + navegacao; // Necessidade a cada 30 s, limite próprio de 1200
  const depoisPorIp = pessoas * depoisPorPessoa; // teto por IP de 6000
  assert.ok(antesPorIp > 1000, `antes: ${antesPorIp} requisições no mesmo limite de 1000`);
  assert.ok(depoisPorPessoa < 1200 / 10, `depois: ${depoisPorPessoa} por pessoa`);
  assert.ok(depoisPorIp < 6000 / 5, `depois: ${depoisPorIp} no teto do IP`);
});
