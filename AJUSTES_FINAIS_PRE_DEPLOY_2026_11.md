# Ajustes finais antes do deploy — atualização operacional nov/2026

Branch: `feat/operacao-logistica-2026-11`. Nada foi mesclado nem publicado.
Complementa `ATUALIZACAO_OPERACIONAL_2026_11.md` e `REVISAO_PRE_PRODUCAO_2026_11.md`.

## 1. Correções realizadas

### 1.1 Aprovação obrigatória antes do envio direto (`ce578a5`)

- `PATCH /api/pedidos/:id/marcar-enviado` recusa pedidos em `aguardando_aprovacao` com 409:
  "Aprove o pedido antes de marcá-lo como enviado. A aprovação libera o pedido para a operação e os benefícios do Natal Premiado."
- A ação não aprova o pedido. A aprovação continua sendo a única operação que libera cupons.
- Pedidos já aprovados (aprovado, separando, separado, faturado; e os legados novo/em_analise) mantêm o avanço excepcional.
  Sair de `aguardando_aprovacao` só é possível aprovando ou cancelando, então qualquer outro status indica aprovação válida.
- Interface: o botão "Marcar como enviado" não aparece em pedido aguardando aprovação; o painel de aprovação explica a regra.
- O histórico real foi consultado somente por leitura; nenhum caso afetado (detalhes na documentação privada).

### 1.2 Limite de requisições e atualizações automáticas (`843057b`)

Servidor (limite geral, antes de qualquer rota):

| Tráfego | Antes | Depois |
|---|---|---|
| Visitante (sem token válido) | 1000 / 15 min por IP | 1000 / 15 min por IP (igual) |
| Usuário autenticado | dividia os 1000 do IP | 1200 / 15 min por usuário |
| Teto por IP (todo o tráfego) | — | 6000 / 15 min |
| Login, cadastro, PIN, criação de pedidos, rotas internas | específicos | inalterados (criação e rotas internas por usuário) |

O usuário é identificado pela assinatura do JWT, sem consulta ao banco; token forjado, expirado ou malformado conta como visitante.
O cabeçalho `Retry-After` passou a ser exposto ao navegador.

Telas:

| Tela | Antes | Depois |
|---|---|---|
| Necessidade de Produção | 15 s | 30 s |
| Dashboard da Logística | 30 s | 60 s |
| Pedidos da Logística | 30 s | 60 s |
| Pedidos do Admin | 60 s | 60 s |
| Painel de vendas | 60 s | 120 s |

- Aba oculta: nenhuma consulta. Janela sem foco: metade da frequência.
- Voltar para a aba: uma consulta. Consulta em andamento não é repetida; alterações locais agendam uma única atualização ao final.
- HTTP 429: as atualizações automáticas param pelo tempo do `Retry-After` (padrão 60 s, máximo 15 min); ações do usuário continuam.

Medição (testes `frontend/test/controlePolling.test.js`), consultas automáticas por pessoa em 15 min com a tela aberta:

| Tela | Antes | Depois | Janela sem foco |
|---|---|---|---|
| Necessidade de Produção | 60 | 30 | 15 |
| Dashboard da Logística | 30 | 15 | 7 |
| Pedidos da Logística | 30 | 15 | 7 |
| Pedidos do Admin | 15 | 15 | 7 |
| Painel de vendas | 15 | 7 | 3 |

Escritório com 10 pessoas no mesmo IP, Necessidade aberta e ~60 requisições de navegação cada:
antes 10 × (60 + 60) = 1200 requisições no mesmo limite de 1000 → bloqueio de todos;
depois 90 por pessoa (limite próprio de 1200) e 900 no IP (teto de 6000).

### 1.3 Conferência e devolução ao estoque (`8808f0f`)

- **Redução abaixo do separado** (ex.: 10 pedidas, 8 separadas, passa a 5): o item fica `excedente`, a tela mostra
  "Devolver ao estoque 3", a ocorrência "Devolver ao estoque 3 un." é registrada, a separação não conclui e a
  conferência não começa. A regularização é a correção explícita da separação pelo operador (fica registrada com o nome dele).
- **Produto removido depois de separado**: cria uma devolução pendente (`devolucoesEstoque`) com produto, quantidade,
  autor e data. Conferência, faturamento e retirada ficam bloqueados com mensagem "Confirme a devolução ao estoque
  (6 un. de Produto B) antes de …". Só a Logística (operador por PIN) ou o Admin encerram, com
  `POST /api/logistica/pedidos/:id/devolucoes/:devolucaoId/confirmar`, que registra quem, quando e uma ocorrência.
  Confirmações simultâneas geram um único registro.
- Ver o aviso ou dar ciência da alteração **não** regulariza nada: a quantidade separada e a devolução continuam pendentes.
- Quantidades separadas e conferidas passam a ser inteiras (nenhum registro existente é afetado).
- Excedente continua sem gerar falta na Necessidade de Produção.

### 1.4 Natal Premiado

Sem mudança de regra além do bloqueio do envio sem aprovação. Verificado com dados sintéticos:
aprovação libera cupons uma vez (aprovação e envio simultâneos: uma aprovação, cupons uma vez);
envio direto depois da aprovação não mexe em conta, movimentos ou auditorias; redução que atinge benefícios
continua exigindo a decisão "manter/adequar"; "manter" preserva os 400 cupons; movimentos e auditorias
anteriores ficam idênticos (só há acréscimos). As suítes próprias da campanha (revisão com cupons já usados,
múltiplos cupons, cumulativo, compras externas, sorteio, cancelamentos) seguem passando.

## 2. Arquivos alterados nesta etapa

Backend: `src/services/pedidoSaidaService.js`, `src/middlewares/rateLimitMiddleware.js`, `src/server.js`,
`src/models/Pedido.js`, `src/utils/pedidoEdicaoAdmin.js`, `src/utils/pedidoAlteracaoLogistica.js`,
`src/utils/pedidoLogistica.js`, `src/utils/pedidoLogisticaView.js`, `src/controllers/logisticaController.js`,
`src/routes/logisticaRoutes.js`, `src/scripts/homologacaoNatal2026.js`;
testes `pedidoSaida.test.js` (regra atualizada), `envioDiretoAprovacao.test.js`, `limiteGeral.test.js`,
`devolucaoEstoque.test.js`, `auditoriaPreProducao.test.js`.

Frontend: `src/components/OrderDetails/OrderDetailModal.jsx`, `StockReturnPanel.jsx` (novo), `OrderItems.jsx`,
`ConferenceItems.jsx`, `OrderDetails.module.css`, `src/utils/productionDemandUpdates.js`, `src/utils/orderOperations.js`,
`src/api/axios.js`, `src/pages/AdminPedidos/AdminPedidos.jsx`, `src/pages/LogisticaPedidos/LogisticaPedidos.jsx`,
`src/pages/LogisticaDashboard/LogisticaDashboard.jsx`, `src/pages/NecessidadeProducao/NecessidadeProducao.jsx`,
`src/pages/ContaDashboard/ContaDashboard.jsx`; testes `controlePolling.test.js`, `orderDetailsRendering.test.js`.

`frontend/src/pages/AdminPrecos/AdminPrecos.module.css` e os demais arquivos preexistentes não foram tocados.

## 3. Testes

| Suíte | Resultado |
|---|---|
| Backend `npm test` | 638 / 638 aprovados, 0 falhas, 0 ignorados |
| Frontend `npm test` | 287 / 287 aprovados, 0 falhas, 0 ignorados |
| Frontend `npm run lint` | sem erros nem avisos |
| Frontend `npm run build` | ok |

Homologação no navegador (banco em memória): pedido aguardando aprovação sem o botão de envio e com a
explicação; API recusando o envio com a mensagem; devolução pendente exibida e confirmada no celular (375 px),
sem rolagem horizontal; console sem erros.

## 4. Riscos residuais

- Limites de requisição ficam na memória de cada instância do Cloud Run (com várias instâncias o limite efetivo é maior).
- O teto por IP comporta cerca de 60 pessoas ativas no mesmo escritório; acima disso, ajustar `maxIp`.
- Excedente por redução depende do operador corrigir a separação; o sistema bloqueia, mas não confirma a devolução física dessas unidades separadamente.
- Não validado: celulares reais, perfil Vendedor na interface (sem conta de homologação), carga em volume de produção, E2E automatizado.
- Modal de pedido aberto na Logística não se atualiza sozinho; edição concorrente aparece como 409 ao salvar (comportamento anterior, seguro).

## 5. Compatibilidade com dados existentes (leitura somente de contagens, 19/11/2026)

Nenhum documento com campos novos, quantidade fracionada (pedida, separada ou conferida) ou produto repetido
no pedido; números na documentação privada. Documentos sem `alertaLogistica` ou
`devolucoesEstoque` funcionam normalmente (testado com pedido legado inserido direto no banco).
Nenhuma migração; campos novos são opcionais; `contadores_pedido` nasce no primeiro pedido.

## 6. Ordem exata de publicação

1. Autorização explícita.
2. Backend (Cloud Run), pelo procedimento interno de publicação (documentação privada, fora do repositório).
3. Conferir `/health/ready` e, autenticado, `GET /api/logistica/dashboard` (deve trazer `metricas.pedidosAlterados`).
4. (Opcional) índices de pedidos: `CONFIRM_INDEX_CREATION=true INDEX_MODELS=Pedido npm run db:create-indexes` em `backend/`.
   Não rodar sem `INDEX_MODELS`.
5. Frontend: merge da branch na `main` (a Vercel publica automaticamente).

## 7. Rollback

- Frontend: "Promote" do deploy anterior na Vercel ou revert do merge na `main`.
- Backend: direcionar 100% do tráfego para a revisão anterior (identificadores no procedimento interno).
- O frontend novo funciona com o backend anterior (Necessidade no formato antigo, indicador de alterados oculto,
  filtro de alterados com aviso). Com o backend anterior: envio direto volta a aceitar pedidos aguardando aprovação
  e devoluções pendentes deixam de bloquear a conferência — evitar ficar nesse estado por muito tempo.
- Banco: nada a desfazer; campos novos são ignorados pela versão anterior; o contador realinha sozinho ao voltar.

## 8. Verificações após o deploy (sem criar dados de teste em produção)

1. `GET /health/ready` = ok.
2. Admin: abrir um pedido aprovado e confirmar que "Marcar como enviado" aparece; pedidos enviados por avanço
   direto continuam aguardando a confirmação do distribuidor.
3. Logística: dashboard mostra "Pedidos alterados — 0"; filtro "Somente pedidos alterados" vazio.
4. Necessidade de Produção por produto e por pedido coerente com a tela anterior.
5. Lista de pedidos do Admin atualiza ao voltar para a aba; nenhum 429 no uso normal (ver logs do Cloud Run).
6. Natal: painel de gestão sem pendências novas de sincronização.

## 9. Parecer

Não há bloqueador técnico conhecido. A atualização está pronta para a sua autorização de produção.

## 10. Publicação segura do backend

- `backend/.gcloudignore` limita o pacote enviado ao Cloud Run a `package.json`, `package-lock.json` e `src/`
  (sem `src/scripts/`): sem `.env`, `node_modules`, testes, relatórios ou documentação.
- As credenciais (`MONGO_URI`, `JWT_SECRET`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) passam a vir do
  Secret Manager; valores não sensíveis (`NODE_ENV=production`, `JWT_EXPIRES_IN`, `CLOUDINARY_CLOUD_NAME`,
  `CORS_ORIGIN`, `FRONTEND_URL`) ficam como variáveis do serviço. A conta de execução recebe
  `roles/secretmanager.secretAccessor` apenas nesses segredos.
- Validado localmente: o pacote instala, sobe sem `.env`, responde ao health check e encerra com mensagem clara
  se faltar uma credencial obrigatória; nenhum valor de credencial está no pacote.
- O procedimento detalhado e os identificadores de produção ficam em documentação privada, fora do repositório.

## 11. Dados internos no repositório

Relatórios de execução de scripts em `backend/reports/` (tabelas de preço, sem dados pessoais) saem do
repositório, exceto os dois usados como referência pelos testes. Remover da versão atual não apaga o
histórico já publicado.
