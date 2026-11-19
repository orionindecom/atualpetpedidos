# Revisão pré-produção — atualização operacional nov/2026

Branch revisada: `feat/operacao-logistica-2026-11` (base `main` em `3f06da5`).
Data: 19/11/2026. Nada foi publicado, mesclado ou alterado em produção.

## 1. Resultado geral

**APROVADA COM RESSALVAS.**

Não há bloqueador técnico conhecido. As verificações críticas foram concluídas com testes
automatizados em banco isolado, homologação no navegador e uma leitura somente de contagens
na base de produção. As ressalvas (seção 9) são decisões de negócio ou riscos operacionais
limitados e documentados.

## 2. Verificação inicial

- Branch correta; 3 commits sobre `main` (`ffbdc58`, `6fae9a4`, `2ea3528`); `main` não avançou.
- Alteração local preexistente: `frontend/src/pages/AdminPrecos/AdminPrecos.module.css`
  (apenas uma linha em branco ao final). Não foi tocada nem incluída em commit.
- Graphify (modo AST) refeito: 1.929 nós, 6.524 arestas. `applyAdminOrderEdit` é chamado só
  por `atualizarPedidoAdmin` → a detecção de alterações cobre o único caminho de edição de itens.
  `gerarNumeroPedido` é chamado só por `criarPedidoComNumeroUnico` (e pelo script de homologação).
- Nenhum arquivo do Natal Premiado foi alterado (exceto o script de homologação local).

## 3. Problemas encontrados nesta revisão

| # | Severidade | Problema | Causa | Correção | Teste | Status |
|---|---|---|---|---|---|---|
| 1 | Média | Necessidade de Produção subcontava faltas em pedidos com o mesmo produto repetido (dado legado) | A nova agregação somava as linhas do produto antes de calcular a falta; o excedente de uma linha "cobria" a outra (251 vs 255 na referência) | Falta calculada por item antes de agrupar, igual à regra anterior | `auditoriaPreProducao.test.js` — referência independente, 94 pedidos | Corrigido |
| 2 | Média | Redução abaixo do separado e remoção de item separado não davam instrução física | O sistema bloqueava a conclusão (excedente), mas não dizia o que fazer com as unidades já separadas | Ocorrência automática "Devolver ao estoque N un." e o aviso do pedido mostra as unidades separadas | Cenários B e D | Corrigido |
| 3 | Média | Frontend novo com backend antigo (deploy fora de ordem ou rollback) mostraria "Nenhuma falta" e "Pedidos alterados — 0", e o filtro de alterados listaria todos os pedidos | Telas dependiam dos campos novos | Adaptador do formato anterior da Necessidade; bloco do dashboard só aparece se o servidor informa o indicador; filtro de alterados exibe aviso se o servidor não o suporta | `pedidosAlteradosNecessidade.test.js` (frontend) | Corrigido |
| 4 | Baixa | Voltar para a aba disparava duas consultas (visibilitychange + focus) | Os dois eventos chamavam a revalidação | Uma consulta por retorno à aba | teste frontend + medição no navegador (1 requisição) | Corrigido |
| 5 | Baixa | Revalidações sobrepostas podiam aplicar resposta antiga por cima da nova | Sem controle de ordem nas listas do Admin, Logística e painel de vendas | Só a resposta mais recente é aplicada | teste frontend | Corrigido |
| 6 | Baixa | Painel do Comercial/Vendedor (`/vendas`) não atualizava o status Entregue sem recarregar | Carregava os pedidos uma vez | Mesma revalidação (60 s, foco, outra aba) | navegador (Comercial) | Corrigido |
| 7 | Baixa | Limite de criação de pedidos (60/15 min) contava por IP | Equipe comercial no mesmo escritório compartilharia o limite | Conta por usuário autenticado (rota já exige login) | auditoria (20 pedidos via API + 80 via gerador) | Corrigido |
| 8 | Média (deploy) | `npm run db:create-indexes` criaria dezenas de índices pendentes em várias coleções | Sem filtro, o script cria os índices de todas as coleções de uma vez, ampliando o impacto da operação | Script aceita `INDEX_MODELS=Pedido`; roteiro atualizado | — | Corrigido |

Arquivos alterados nesta revisão: `backend/src/services/necessidadeProducaoService.js`,
`backend/src/utils/pedidoEdicaoAdmin.js`, `backend/src/middlewares/rateLimitMiddleware.js`,
`backend/src/scripts/createIndexes.js`, `frontend/src/utils/productionDemand.js`,
`frontend/src/utils/productionDemandUpdates.js`, `frontend/src/utils/orderChanges.js`,
`frontend/src/pages/NecessidadeProducao/NecessidadeProducao.jsx`,
`frontend/src/pages/LogisticaDashboard/LogisticaDashboard.jsx`,
`frontend/src/pages/LogisticaPedidos/LogisticaPedidos.jsx`,
`frontend/src/pages/AdminPedidos/AdminPedidos.jsx`,
`frontend/src/pages/ContaDashboard/ContaDashboard.jsx`, testes novos e os dois relatórios.

## 4. Integridade logística (banco em memória, API real)

| Cenário | Resultado verificado |
|---|---|
| A — 10 pedidas, 6 separadas, sobe para 15 | Pedido 15, separado 6, falta 9 na Necessidade, alerta ativo, dashboard 1. Em pedido já conferido: conferência arquivada em `historicoConferencias`, separação reaberta, separado preservado. |
| B — 10 pedidas, 8 separadas, cai para 5 | Separado continua 8 e o item fica `excedente` (falta 0). Ocorrência "Devolver ao estoque 3 un.". Concluir a separação é bloqueado (409 `quantidade_excedente`); separado acima do pedido é recusado; corrigindo para 5 o pedido avança. Pedido conferido volta para separação. |
| C — produto novo com 12 | Começa com 0 separado e `pendente`; falta 12; alerta ativo. Pedido conferido deixa de estar conferido e volta para separação. |
| D — remover produto com 6 separadas | Item sai do pedido; histórico guarda `quantidadeSeparadaNoMomento: 6`; ocorrência "Devolver ao estoque 6 un. já separadas"; item restante continua válido. |
| E — concorrência | Conclusão da conferência com versão anterior: 409, edição comercial preservada. Com versão nova: 409 (conferência precisa reiniciar). 12 rodadas de ciência + edição simultâneas: nenhuma edição aceita ficou sem alerta, edição recusada não grava nada, uma revisão por alteração sem lacunas. |

Também verificado: abrir o pedido não remove o alerta; token de operador de outro pedido é recusado (428);
pedido histórico com `historicoAlteracoes` antigo não aparece como alterado; pedido cancelado deixa
de contar; contador é por pedido (duas alterações = 1).

## 5. Necessidade de Produção

- Referência escrita do zero sobre os documentos brutos (não usa a agregação nem o cálculo antigo):
  94 pedidos sintéticos em todos os estados (separando parcial/total/sem separação, aprovado,
  separado, faturado, enviado, entregue, cancelado, aguardando), mais três inconsistentes
  (separando com entrega, com retirada, com histórico de entrega) e um com produto repetido.
- Resultado após a correção nº 1: total, produtos, pedidos afetados, falta por produto e por pedido
  e detalhes batem com a referência; somando todas as páginas das duas visões chega-se ao mesmo
  total; paginação não muda o resumo; busca filtra sem alterar o resumo; caracteres especiais na busca são seguros.
- Interface (navegador): desktop e 375 px sem rolagem horizontal, expansão por produto e por pedido,
  selo "Alterado", link "Abrir pedido" levando à identificação do operador.
- Desempenho: a agregação usa apenas `status` no `$match`; o volume atual não exige índice adicional
  (avaliação com dados reais na documentação privada).

## 6. Campanha Natal Premiado 2026

Teste sintético (banco em memória, modo cumulativo ativo):

- Aprovação de R$ 12.000 libera 100 cupons; segunda aprovação é recusada (409), sem auditoria duplicada.
- Pedido aprovado em separação aumentado para R$ 20.000: 200 cupons pela regra existente, alerta logístico criado.
- Edição sem mudança: cupons inalterados; edições não geram evento de aprovação.
- Ciência da Logística não altera nada na campanha.
- Envio direto de pedido não aprovado (R$ 30.000): nenhum cupom, nenhum lote; cancelamento depois também não mexe no saldo.
- Cancelamento de pedido aprovado com benefícios: abre a revisão administrativa (fluxo existente).
- Suítes existentes do Natal (cumulativo, múltiplos cupons, revisão, transição, links, sorteio,
  compras externas, ativação, alertas): todas passando. Código da campanha não foi alterado.
- Efeito colateral positivo: valores agora são arredondados em centavos, o que só elimina resíduos
  de ponto flutuante perto de uma faixa (ex.: 9999,999999 deixa de ficar abaixo de 10.000).

### "Marcar como enviado" em pedido aguardando aprovação

Fato: o pedido pula a aprovação, então nunca libera cupons; não há inconsistência de saldo
(nada é concedido), mas o distribuidor pode não receber benefícios a que teria direito.
O histórico real foi consultado (somente leitura); o resultado está na documentação privada.

| Opção | Consequência |
|---|---|
| Manter | Sem mudança de código. Risco de um envio sem aprovação deixar cupons sem liberar, e de a aprovação não ser mais possível depois (status já não é "aguardando"). Correção seria manual. |
| Exigir aprovação antes do envio | Uma regra a mais no backend (409 se `aguardando_aprovacao`). Elimina o risco. Pelo histórico consultado, não altera a rotina. O Admin precisaria aprovar antes, um clique. |
| Confirmação explícita | Mantém a flexibilidade, com aviso de que os cupons não serão liberados. Depende de atenção humana; o risco continua. |

**Recomendação:** exigir aprovação antes do envio direto. É a opção mais segura para a campanha
e, pelos dados, não muda a rotina. Não foi implementada: depende de autorização comercial.

## 7. Status Entregue

- Backend: confirmação grava `entregue` + `dataEntrega` + histórico; Admin, Comercial, Vendedor, Logística e
  distribuidor leem Entregue (teste integrado); repetição 409; outro distribuidor 403.
- Navegador: Admin e Comercial viram "Enviado" mudar para "Entregue" ao voltar para a aba depois da
  confirmação; continuou após recarregar e após nova sessão.
- Falha temporária da API: a revalidação falha em silêncio, os dados atuais permanecem, sem logout e sem mensagem de erro; a próxima tentativa recupera.
- Uma requisição por retorno à aba; nenhuma requisição em 20 s de tela parada além do intervalo;
  listeners e intervalos removidos ao sair da tela (teste). Duplicidades vistas no modo de desenvolvimento
  vêm do `StrictMode` do React e não ocorrem no build de produção.
- 60 s é adequado: o retorno à aba já atualiza na hora; intervalo menor só aumentaria carga na lista completa.
- Vendedor: validado pela API; a tela `/vendas` usa o mesmo código validado com o Comercial. A conta
  de homologação não tem vendedor, então não houve teste visual com esse perfil.

## 8. Numeração, segurança e compatibilidade

**Numeração:** 100 pedidos simultâneos continuando de `0950` → 0951–1050 sem colisão e sem salto;
pedido de outro dia não interfere; convivência/rollback com o backend anterior (que numera por "maior + 1")
realinha o contador na colisão (1051–1053 externos → próximo 1054); acima de 9999 usa comparação numérica;
índice único recusa duplicidade direta; contador fica no banco, então reinício e várias instâncias do
Cloud Run são seguros. O índice único de `numeroPedido` é obrigatório. Limitação conhecida: uma falha de gravação
depois de reservar o número deixa um salto; se o contador for zerado manualmente, números vagos antigos
podem ser reutilizados (sempre únicos).

**Segurança:** todos os endpoints novos exigem token (401 sem token ou inválido), recusam cliente,
vendedor, comercial, marketing e groomer (403), recusam usuário desativado, validam ObjectId (400),
revisão inteira positiva (400), parâmetros de busca/paginação (400) e escapam regex. Logística só confirma
ciência com PIN do próprio pedido; pedido aguardando aprovação é recusado. O distribuidor não recebe
nenhum campo do alerta. Rate limit: as rotas internas e a criação de pedidos contam por usuário
autenticado (sempre depois do login); o limite geral de 1.000 requisições/15 min por IP continua antes de
tudo. Risco residual: escritório com muitos usuários na Necessidade de Produção (atualiza a cada 15 s)
pode se aproximar do limite geral por IP; os limites são por instância do Cloud Run.

**Compatibilidade (verificada na base real, somente contagens; números na documentação privada):** nenhum
documento usa os campos novos nem tem quantidade fracionada, produto repetido, separado acima do pedido,
subtotal com resíduo ou ausência de `__v`. Portanto as validações novas não bloqueiam pedidos existentes.

- Backend novo + frontend antigo: compatível (formato antigo da Necessidade mantido; campos extras ignorados).
- Frontend novo + backend antigo: compatível após a correção nº 3.
- Ordem: backend → (opcional) índices de pedidos → frontend.
- Índices: `CONFIRM_INDEX_CREATION=true INDEX_MODELS=Pedido npm run db:create-indexes` cria os 8 índices de
  pedidos (inclui o parcial de alertas). Não rodar sem `INDEX_MODELS`.
- Migrações: nenhuma. Coleção `contadores_pedido` nasce no primeiro pedido.
- Rollback: Vercel "Promote" do deploy anterior; Cloud Run `update-traffic` para a revisão anterior.
  Campos novos são ignorados pelo backend anterior; ao voltar, o contador realinha sozinho.

## 9. Pendências

- **Decisão comercial:** envio direto a partir de `aguardando_aprovacao` (seção 6).
- **Falta de ambiente:** celulares reais (só emulação 375 px); vendedor sem conta de homologação para teste visual;
  teste de carga em volume de produção; E2E automatizado (projeto sem Playwright/Cypress).
- **Sem cobertura automatizada de UI:** componentes React são cobertos por testes de utilitários e pela
  homologação manual, não por testes de renderização.
- **Operacional:** modal de pedido aberto na Logística não se atualiza sozinho; uma edição concorrente
  aparece como 409 ao salvar e pede recarregar (comportamento anterior, seguro).
- Bundle do frontend com 785 kB (aviso do Vite, pré-existente); `GET /api/pedidos` sem paginação.

## 10. Testes executados

| Suíte | Resultado |
|---|---|
| Backend `npm test` | 624 testes, 624 aprovados, 0 falhas, 0 ignorados |
| Frontend `npm test` | 281 testes, 281 aprovados, 0 falhas, 0 ignorados |
| Frontend `npm run lint` | 0 erros, 0 avisos |
| Frontend `npm run build` | ok |
| Novos nesta revisão | backend `auditoriaPreProducao.test.js` (10), frontend +4 em `pedidosAlteradosNecessidade.test.js` |

## 11. Recomendação final

Sim, tecnicamente a Central está pronta para receber a atualização, com as ressalvas acima.
Evidências: suites completas verdes; cenários A–E e concorrência verificados na API real com banco
isolado; Necessidade conferida contra referência independente; Natal sem regressão em teste sintético e
nas suítes próprias; dados reais compatíveis (leitura somente de contagens); rollback sem migração.
Recomendo autorizar o deploy na ordem backend → índices de pedidos (opcional) → frontend, e decidir
separadamente a regra do envio direto.
