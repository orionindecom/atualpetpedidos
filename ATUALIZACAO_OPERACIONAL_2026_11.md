# Atualização operacional — novembro de 2026

Central Comercial Atual Pet. Branch: `feat/operacao-logistica-2026-11`.

Atualizações posteriores: `REVISAO_PRE_PRODUCAO_2026_11.md` (revisão) e `AJUSTES_FINAIS_PRE_DEPLOY_2026_11.md` (envio direto com aprovação, limites de requisição, devolução ao estoque e plano de publicação final).

Escopo: correção do status Entregue, estabilização do Novo Pedido, Necessidade de
Produção 2.0, Pedidos Alterados na Logística e ajustes de segurança/performance.
Nenhum dado de produção foi lido ou alterado durante o desenvolvimento: todos os
testes e a homologação usam MongoDB em memória (`mongodb-memory-server`).

## 1. Diagnóstico (linha de base em 19/11/2026)

| Verificação | Antes | Depois |
|---|---|---|
| Backend `npm test` | 605 testes, 591 ok, **14 falhas** | 614 testes, **614 ok** |
| Frontend `npm test` | 273 ok | 277 ok |
| Frontend `npm run lint` | 0 erros | 0 erros |
| Frontend `npm run build` | ok (aviso de chunk > 500 kB) | ok (mesmo aviso) |
| TypeScript | não se aplica: o projeto é JavaScript (ESM) | — |

Mapeamento da arquitetura feito com Graphify (modo AST, sem LLM): 246 arquivos,
1.879 nós, 6.375 arestas. Nós centrais do fluxo de pedidos:
`pedidoPossuiEntregaConfirmada` (15 conexões), `pedidoLogistica.js`,
`pedidoEdicaoAdmin.js`, `logisticaController.js`.

### Problemas encontrados

| Severidade | Problema | Causa raiz |
|---|---|---|
| Alta | Painel do Admin mantinha "Enviado" depois de o distribuidor confirmar o recebimento | O backend gravava `entregue` + `dataEntrega` corretamente (comprovado por teste integrado com todos os perfis). A tela `/pedidos` carregava a lista uma única vez e nunca revalidava; abrir o detalhe mostrava "Entregue", mas o cartão da lista continuava "Enviado" até recarregar a página. |
| Alta | Pedidos com quantidade fracionada (ex.: 2,5 un.) eram aceitos | Validação usava `toPositiveNumber` sem exigir inteiro, na criação e na edição. |
| Alta | Edição do pedido descartava itens em silêncio | Itens inválidos, repetidos, inativos ou sem preço eram filtrados sem aviso; itens repetidos geravam duas linhas do mesmo produto. |
| Média | Numeração podia falhar com muitos pedidos simultâneos | `gerarNumeroPedido` lia o maior número do dia e somava 1; acessos concorrentes geravam o mesmo número e dependiam de 5 tentativas (HTTP 500 acima disso). Ordenação alfabética também quebraria acima de 9999 pedidos/dia. |
| Média | Resíduos de ponto flutuante em subtotais (ex.: 0,30000000000000004) | `valorUnitario * quantidade` sem arredondamento em centavos. |
| Média | 14 testes do Novo Pedido falhando | Fixture de teste desatualizada: `gerarNumeroPedido` passou a usar `Pedido.findOne`, que não estava simulado; o Mongoose aguardava conexão por 10 s e a API respondia 500. Não era defeito em produção. |
| Média | Limite de requisições por IP podia bloquear equipes no mesmo escritório | `adminLimiter` (300 req/15 min) contava por IP mesmo em rotas autenticadas. |
| Baixa | Observação alterada não aparecia para a Logística | O histórico de alterações ignorava mudanças só na observação, que é impressa na folha de separação. |

### Pontos verificados sem defeito

- Confirmação de recebimento: filtro atômico por `clienteId` + `status: "enviado"`; outro distribuidor recebe 403; Admin não marca Entregue diretamente (409).
- Avanço direto (`envio_direto_admin`): grava status, data e histórico em uma só operação com controle de versão; repetições são idempotentes; não inventa aprovação, separação, conferência ou faturamento; pedidos enviados saem da Necessidade de Produção.
- Isolamento entre distribuidores, carteira do vendedor e acesso a PDFs: cobertos pelos testes existentes, que seguem passando.
- CORS por lista de origens, JWT HS256 com expiração (8 h padrão), `tokenVersion`, PIN de operador com limite próprio.

## 2. Correções

| Problema | Solução | Arquivos |
|---|---|---|
| Status Entregue desatualizado no Admin | Lista revalida ao focar a aba, ao voltar para a aba, a cada 60 s e quando outra aba altera pedidos; abrir o detalhe sincroniza o cartão com o servidor. Logística (lista e dashboard) revalida a cada 30 s. | `frontend/src/pages/AdminPedidos/AdminPedidos.jsx`, `frontend/src/utils/productionDemandUpdates.js`, `frontend/src/pages/LogisticaPedidos/LogisticaPedidos.jsx`, `frontend/src/pages/LogisticaDashboard/LogisticaDashboard.jsx` |
| Quantidades fracionadas | Backend exige inteiro entre 1 e 999999 na criação e edição; campos com `step="1"` e validação no navegador. | `backend/src/controllers/pedidoController.js`, `frontend/src/pages/Catalogo/Catalogo.jsx`, `frontend/src/pages/AdminPedidos/AdminPedidos.jsx` |
| Itens descartados na edição | Edição rejeita itens inválidos, repetidos, inativos ou sem preço com mensagem clara (HTTP 400), sem gravar nada. | `backend/src/controllers/pedidoController.js` |
| Numeração concorrente | Contador atômico por dia (`contadores_pedido`, `$inc`). No primeiro uso do dia o contador é alinhado ao maior número já emitido (`$max`), então a implantação no meio do dia continua a sequência. Colisões ainda realinham e tentam de novo. | `backend/src/models/ContadorPedido.js`, `backend/src/utils/gerarNumeroPedido.js` |
| Centavos | Subtotal e total arredondados em centavos. | `backend/src/controllers/pedidoController.js` |
| Testes do Novo Pedido | Fixture simula o contador. 46/46 passam. | `backend/test/novosPedidosApi.test.js` |
| Limite por IP | Rotas autenticadas contam por usuário; sem usuário, por IP. O limite geral por IP (1000/15 min) continua. | `backend/src/middlewares/rateLimitMiddleware.js` |

Testes de comprovação: `backend/test/fluxoEntregaIntegrado.test.js` (envio direto →
confirmação → Entregue para Admin, Comercial, Vendedor, Logística, distribuidor e
dashboard; fluxo normal; negações) e `backend/test/pedidosAlteradosNecessidade.test.js`
(numeração com 25 pedidos simultâneos, frações, repetidos, inativos, centavos).

## 3. Necessidade de Produção 2.0

### Regra de cálculo (mantida)

- Somente pedidos `separando`, sem `dataEntrega`, `retiradoEm` ou histórico de entrega/retirada.
- Falta = quantidade pedida − quantidade separada; separação não informada conta como 0; só faltas > 0.
- Aprovados sem separação, separados, faturados, enviados, entregues, retirados e cancelados não entram.
- Itens incluídos durante a separação começam com separado = 0 (comportamento existente preservado).

### Implementação

- `GET /api/logistica/necessidade-producao?visao=produtos|pedidos&busca=&ordenar=&pagina=&limite=`
  calcula tudo em uma agregação no MongoDB (`backend/src/services/necessidadeProducaoService.js`).
  As duas visões e o resumo partem das mesmas linhas de falta (pedido × produto), o que impede divergência.
- Sem `visao`, o endpoint devolve o formato anterior (para telas abertas durante a implantação).
- Paginação, busca e ordenação no banco; apenas a página atual é transferida.
- Teste de equivalência compara o novo cálculo com o cálculo anterior (`calcularNecessidadeProducao`).

### Interface (`frontend/src/pages/NecessidadeProducao`)

- **Faltantes por produto** (visão principal): nome, linha · categoria, falta total, pedidos afetados.
  "Ver pedidos (N)" abre exatamente os pedidos com a falta: pedido, distribuidor, pedido/separado/falta e
  "Abrir pedido" (Admin abre em `/pedidos?pedido=…`; Logística abre em `/logistica/pedidos?pedido=…` com identificação do operador).
- **Faltantes por pedido**: cada pedido em uma linha resumida (número, distribuidor, data, status, produtos
  faltantes, falta total, selo "Alterado"). Os produtos só aparecem ao expandir.
- Busca, ordenação (maior falta, mais pedidos/produtos, mais antigos, nome/número) e paginação de 12.
- Celular: cartões empilhados com rótulos; verificado sem rolagem horizontal em 375 px.
- O cadastro de produtos não possui código/SKU; a tela mostra linha e categoria. Criar SKU exige decisão de cadastro.

## 4. Pedidos Alterados

### Detecção

Uma alteração gera alerta quando **as duas condições** valem:

1. Muda o trabalho físico: produto incluído, removido ou com nova quantidade, ou observação do pedido alterada.
2. O pedido já estava na fila da Logística: `aprovado`, `novo`, `em_analise`, `separando`, `separado` (ou `faturado`).

Não geram alerta: pedido novo, edição antes da aprovação, mudança só de preço, mudanças de status,
separação, conferência, timestamps.

A detecção fica em `applyAdminOrderEdit` (`backend/src/utils/pedidoEdicaoAdmin.js`), usado pelos dois
caminhos de edição (com e sem revisão do Natal), e usa `backend/src/utils/pedidoAlteracaoLogistica.js`.

### Persistência

Campo novo em `Pedido`, `alertaLogistica`:
`pendente`, `revisao` (cresce a cada alteração), `revisaoConferida`, `alteracoesPendentes`,
`primeiraAlteracaoPendenteEm`, `ultimaAlteracaoEm`, `ultimaAlteracaoPor`, `conferidoEm`, `conferidoPor`.
Cada entrada de `historicoAlteracoes` recebe `revisaoLogistica` (e `observacaoAlterada`), então nenhuma
alteração se perde. As ciências ficam em `historicoCienciasLogistica` (revisão, quantidade conferida,
quem — usuário e operador por PIN —, quando, status do pedido) e aparecem na linha do tempo.

Várias alterações no mesmo pedido contam como **um** pedido no dashboard.

### Dashboard, filtro e ciência

- Dashboard da Logística: bloco "Pedidos alterados — N" no topo, com "Ver pedidos alterados" (celular: botão largo).
- O botão abre a tela de pedidos existente com `?alterados=true` (filtro "Somente pedidos alterados"),
  sem página duplicada. Cartões alterados têm faixa laranja e o selo "Alteração não conferida".
- No detalhe, o aviso "Pedido alterado — revise antes de continuar" lista as mudanças (sem valores para a
  Logística) e oferece "Marcar alteração como conferida".
- `POST /api/logistica/pedidos/:id/alteracoes/ciencia` com `{ revisao }`:
  - exige perfil com acesso logístico (Logística com operador identificado por PIN, ou Admin);
  - grava de forma atômica somente se a revisão vista ainda for a atual;
  - se chegou alteração nova, responde 409 com os dados atualizados e mantém o alerta;
  - repetição ou confirmação simultânea responde 200 sem duplicar histórico;
  - incrementa a versão do pedido, então formulários abertos com a versão anterior precisam recarregar.
- A ciência não altera separação nem substitui a conferência obrigatória.
- Controle por equipe (um estado compartilhado), com registro de quem confirmou.

### Pedidos em separação

Quantidades já separadas são preservadas; itens novos começam em 0; redução abaixo do separado vira
"excedente" e bloqueia a conclusão da separação até correção; a Necessidade de Produção recalcula na hora.

## 5. Natal Premiado 2026

Sem mudança de regra. Liberação de cupons continua na aprovação. Pontos de contato revisados:

- A edição do pedido continua passando por `avaliarReducaoPedido`/`aplicarRevisaoBeneficios`; o alerta
  logístico é gravado no mesmo `save` (dentro da transação quando há revisão).
- Arredondamento em centavos só remove resíduo de ponto flutuante; não muda faixas.
- Testes do Natal (cumulativo, múltiplos cupons, revisão, transição, links públicos) seguem passando.

**Decisão pendente (não alterada):** o Admin pode usar "Marcar como enviado" em pedido ainda
`aguardando_aprovacao`. Nesse caso o pedido nunca passa pela aprovação e não libera cupons do Natal.
Isso é comportamento existente e testado ("não inventa aprovação"). Se o desejado for exigir aprovação
antes do envio direto, é uma mudança de regra comercial a autorizar.

## 6. Testes

Executados nesta máquina, com banco em memória:

- Backend: `npm test` 614/614 (eram 605 com 14 falhas).
- Frontend: `npm test` 277/277, `npm run lint` sem erros, `npm run build` ok.
- Novos testes backend: `fluxoEntregaIntegrado.test.js` (3), `pedidosAlteradosNecessidade.test.js` (6).
- Novos testes frontend: `pedidosAlteradosNecessidade.test.js` (4).

Validação no navegador (homologação local `backend-homolog` + `frontend`):

- Dashboard da Logística com "Pedidos alterados — 2" (desktop e 375 px).
- Filtro "Somente pedidos alterados", abertura com PIN, aviso no detalhe, ciência e contador caindo para 1.
- Necessidade por produto com detalhe dos pedidos (desktop e 375 px, sem rolagem horizontal).
- Link "Abrir pedido" levando à identificação do operador.
- Admin em `/pedidos`: pedido em "Enviado"; distribuidor confirma por outra sessão; ao focar a aba o
  cartão muda para "Entregue"; após recarregar continua "Entregue". Console sem erros.

Não validado: navegadores reais iOS/Android (apenas emulação), carga com volume de produção, E2E automatizado
(o projeto não tem Playwright/Cypress configurado).

## 7. Publicação

### Alterações de banco

- Coleção nova `contadores_pedido` (criada sob demanda; não precisa de migração).
- Campos novos opcionais em `pedidos`: `alertaLogistica`, `historicoCienciasLogistica`,
  `historicoAlteracoes[].revisaoLogistica`, `historicoAlteracoes[].observacaoAlterada`.
- Índice novo parcial `alerta_logistica_pendente` (`{ status: 1, "alertaLogistica.ultimaAlteracaoEm": -1 }`, apenas pendentes).
- Situação inicial: **nenhum pedido histórico fica marcado como alterado**. O alerta só nasce em edições após a implantação.
- Nenhuma migração destrutiva.

### Checklist

1. Revisar e aprovar a branch `feat/operacao-logistica-2026-11`.
2. Backend primeiro (o formato antigo da Necessidade continua disponível para o frontend atual):
   pelo procedimento interno de publicação (documentação privada, fora do repositório).
3. (Opcional) Criar somente os índices de pedidos: `CONFIRM_INDEX_CREATION=true INDEX_MODELS=Pedido npm run db:create-indexes` em `backend/`.
   Não rodar o script sem `INDEX_MODELS`: sem o filtro ele cria os índices de todas as coleções de uma vez.
4. Conferir `/health/ready` e um `GET /api/logistica/dashboard` autenticado (campo `metricas.pedidosAlterados`).
5. Frontend: merge na `main`; a Vercel publica automaticamente.
6. Smoke test: criar pedido de teste? **Não em produção.** Validar só leitura: dashboard, filtro de alterados (deve vir vazio), Necessidade por produto/pedido, lista de pedidos do Admin.

### Rollback

- Frontend: reverter o merge na `main` (Vercel republica) ou "Promote" do deploy anterior na Vercel.
- Backend: direcionar 100% do tráfego para a revisão anterior (identificadores no procedimento interno).
- Banco: os campos novos são opcionais e ignorados pela versão anterior. A coleção `contadores_pedido`
  pode ficar; se o backend anterior voltar, ele volta a numerar pelo maior número do dia, sem conflito.
  O índice parcial pode ficar ou ser removido (`dropIndex("alerta_logistica_pendente")`) sem perda de dados.

### Pendências

- Decisão sobre envio direto antes da aprovação (seção 5).
- SKU/código de produto não existe no cadastro.
- Bundle do frontend com 782 kB (aviso do Vite): divisão por rotas reduziria o carregamento inicial; não feito por risco/escopo.
- `GET /api/pedidos` (lista do Admin/Comercial) ainda carrega todos os pedidos sem paginação; com o crescimento
  da base, recomenda-se paginar no servidor como na Logística.
- Limite de requisições é por instância do Cloud Run (memória local); com várias instâncias o limite efetivo é maior.
- Numeração usa o fuso do servidor (Cloud Run em UTC): pedidos após 21h (Brasília) recebem a data do dia seguinte. Comportamento anterior, mantido.
