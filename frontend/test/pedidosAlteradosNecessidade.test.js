import test from "node:test";
import assert from "node:assert/strict";
import { describeOrderChange } from "../src/utils/orderChanges.js";
import {
  buildProductionDemandParams,
  normalizeProductionDemandResponse,
  productionDemandOrderLink,
  PRODUCTION_DEMAND_SORTS,
} from "../src/utils/productionDemand.js";
import {
  createLatestRequestGuard,
  notifyProductionDemandUpdate,
  subscribeOrderUpdates,
  subscribeProductionDemandUpdates,
} from "../src/utils/productionDemandUpdates.js";

test("descrição das alterações mostra inclusão, remoção, quantidade e observação sem valores", () => {
  const linhas = describeOrderChange({
    observacaoAlterada: true,
    itens: [
      { tipo: "adicionado", nomeProduto: "Perfume 1L", quantidadeNova: 3 },
      { tipo: "removido", nomeProduto: "Condicionador", quantidadeAnterior: 4 },
      { tipo: "quantidade_alterada", nomeProduto: "Shampoo", quantidadeAnterior: 10, quantidadeNova: 12 },
      { tipo: "preco_alterado", nomeProduto: "Shampoo", valorUnitarioNovo: 99 },
    ],
  });
  assert.deepEqual(linhas, [
    "Perfume 1L: incluído com 3 un.",
    "Condicionador: removido (antes 4 un.)",
    "Shampoo: 10 → 12 un.",
    "Observação do pedido alterada",
  ]);
  assert.ok(linhas.every((linha) => !linha.includes("R$") && !linha.includes("99")));
});

test("pedido afetado na necessidade abre na tela permitida para cada perfil", () => {
  assert.equal(
    productionDemandOrderLink("logistica", { pedidoId: "abc", numeroPedido: "AP-1" }),
    "/logistica/pedidos?pedido=abc&numero=AP-1"
  );
  assert.equal(productionDemandOrderLink("admin", { pedidoId: "abc", numeroPedido: "AP-1" }), "/pedidos?pedido=abc");
});

test("parâmetros da necessidade usam a visão, ordenação e paginação; busca vazia é omitida", () => {
  assert.deepEqual(buildProductionDemandParams({ view: "pedidos", ordenar: "antigos", busca: "", pagina: 2, limite: 12 }), {
    visao: "pedidos", ordenar: "antigos", pagina: 2, limite: 12,
  });
  assert.equal(buildProductionDemandParams({ view: "produtos", ordenar: "falta", busca: "shampoo", pagina: 1, limite: 12 }).busca, "shampoo");
  assert.deepEqual(PRODUCTION_DEMAND_SORTS.produtos.map(([valor]) => valor), ["falta", "pedidos", "nome"]);
});

test("listas de pedidos revalidam em intervalo próprio, no foco e após alterações em outra aba", () => {
  const browser = new EventTarget();
  browser.document = new EventTarget();
  browser.document.visibilityState = "visible";
  browser.localStorage = { setItem(key, value) { browser.lastWrite = { key, value }; } };
  browser.setInterval = (callback, delay) => { browser.tick = callback; browser.delay = delay; return 7; };
  browser.clearInterval = (id) => { assert.equal(id, 7); browser.tick = null; };
  let refreshes = 0;
  const unsubscribe = subscribeOrderUpdates(() => refreshes++, { intervalMs: 60000, browser });
  assert.equal(browser.delay, 60000);
  browser.tick();
  browser.dispatchEvent(new Event("focus"));
  notifyProductionDemandUpdate({ method: "post", url: "/logistica/pedidos/1/alteracoes/ciencia" }, browser);
  assert.equal(refreshes, 3);
  browser.document.visibilityState = "hidden";
  browser.tick();
  assert.equal(refreshes, 3, "aba oculta não consulta");
  unsubscribe();
  assert.equal(browser.tick, null);
});

test("unidades já separadas em item removido ou reduzido viram instrução de devolução", () => {
  assert.deepEqual(describeOrderChange({ itens: [
    { tipo: "removido", nomeProduto: "B", quantidadeAnterior: 6, quantidadeSeparadaNoMomento: 6 },
    { tipo: "quantidade_alterada", nomeProduto: "A", quantidadeAnterior: 10, quantidadeNova: 5, quantidadeSeparadaNoMomento: 8 },
    { tipo: "quantidade_alterada", nomeProduto: "C", quantidadeAnterior: 10, quantidadeNova: 15, quantidadeSeparadaNoMomento: 6 },
  ] }), [
    "B: removido (antes 6 un.) — devolver ao estoque 6 un. já separadas",
    "A: 10 → 5 un. — 8 já separadas, devolver 3 un.",
    "C: 10 → 15 un.",
  ]);
});

test("voltar para a aba dispara uma única consulta (visibilitychange + focus)", () => {
  const browser = new EventTarget();
  browser.document = new EventTarget();
  browser.document.visibilityState = "visible";
  browser.setInterval = () => 1;
  browser.clearInterval = () => {};
  let refreshes = 0;
  const unsubscribe = subscribeProductionDemandUpdates(() => refreshes++, browser);
  browser.document.dispatchEvent(new Event("visibilitychange"));
  browser.dispatchEvent(new Event("focus"));
  assert.equal(refreshes, 1);
  unsubscribe();
  browser.document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(refreshes, 1, "listeners removidos ao desmontar");
});

test("somente a resposta mais recente é aplicada", () => {
  const guard = createLatestRequestGuard();
  const primeira = guard.next();
  const segunda = guard.next();
  assert.equal(primeira(), false);
  assert.equal(segunda(), true);
  guard.invalidate();
  assert.equal(segunda(), false);
});

test("resposta do backend anterior é convertida sem perder faltas nem pedidos afetados", () => {
  const legado = {
    resumo: { quantidadeFaltante: 15, quantidadePedidos: 2, quantidadeProdutos: 2 },
    produtos: [
      { produtoId: "p1", nomeProduto: "Shampoo", quantidadeFaltante: 12, quantidadePedidos: 2 },
      { produtoId: "p2", nomeProduto: "Perfume", quantidadeFaltante: 3, quantidadePedidos: 1 },
    ],
    pedidos: [
      { _id: "o1", numeroPedido: "AP-1", cliente: "Dist A", status: "separando", createdAt: "2026-11-01", quantidadeFaltante: 10,
        itens: [{ produtoId: "p1", nomeProduto: "Shampoo", quantidadeSolicitada: 10, quantidadeAtendida: 3, quantidadeFaltante: 7 }, { produtoId: "p2", nomeProduto: "Perfume", quantidadeSolicitada: 3, quantidadeAtendida: 0, quantidadeFaltante: 3 }] },
      { _id: "o2", numeroPedido: "AP-2", cliente: "Dist B", status: "separando", createdAt: "2026-11-02", quantidadeFaltante: 5,
        itens: [{ produtoId: "p1", nomeProduto: "Shampoo", quantidadeSolicitada: 5, quantidadeAtendida: 0, quantidadeFaltante: 5 }] },
    ],
  };
  const produtos = normalizeProductionDemandResponse(legado, { view: "produtos", limite: 1 });
  assert.equal(produtos.paginacao.totalItens, 2);
  assert.equal(produtos.registros.length, 1);
  assert.deepEqual(produtos.registros[0].pedidos.map((p) => [p.numeroPedido, p.quantidadeFaltante, p.quantidadeSeparada]), [["AP-1", 7, 3], ["AP-2", 5, 0]]);
  const pedidos = normalizeProductionDemandResponse(legado, { view: "pedidos", ordenar: "antigos", busca: "dist b" });
  assert.deepEqual(pedidos.registros.map((p) => p.numeroPedido), ["AP-2"]);
  assert.equal(pedidos.resumo.quantidadeFaltante, 15);
  const novo = { visao: "produtos", registros: [], resumo: legado.resumo, paginacao: {} };
  assert.equal(normalizeProductionDemandResponse(novo, { view: "produtos" }), novo);
  assert.throws(() => normalizeProductionDemandResponse({ mensagem: "x" }, { view: "produtos" }));
});
