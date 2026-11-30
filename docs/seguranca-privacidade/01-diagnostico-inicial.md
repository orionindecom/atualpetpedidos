# 1. Diagnóstico inicial

Data: 30/11/2026. Base: `main` em `07f49c6` (produção desde 19/11/2026).

## 1.1 Estado do Git

- Alterações locais preexistentes preservadas e **não** incluídas nos commits: `frontend/src/pages/AdminPrecos/AdminPrecos.module.css` (modificado), `AGENTS.md`, `NATAL_*.md`, pastas de ferramentas (`.claude/`, `.cursor/` etc.) e `frontend/src/assets/natal-2026/mascote-laranja.png` (não rastreados).
- Branch criada: `feat/security-privacy-lgpd`.

## 1.2 Arquitetura identificada

| Camada | Tecnologia |
|---|---|
| Frontend | React 19 + Vite 8 + React Router 7, hospedado na Vercel (SPA com rewrite para `/`) |
| Backend | Node 22, Express 5, Mongoose 9, ESM; Google Cloud Run (`southamerica-east1`) |
| Banco | MongoDB Atlas (sem transações multi-documento no código; replica set nos testes) |
| Arquivos | Cloudinary (produtos, materiais, comprovantes do Natal); pasta local `src/uploads` legada |
| Segredos | Google Secret Manager (Mongo, JWT, Cloudinary) desde 19/11/2026 |
| Testes | `node --test` + `mongodb-memory-server` (backend); `node --test` com leitura de código (frontend) |

## 1.3 Perfis e níveis de acesso

Perfis (`Usuario.tipo`): `admin`, `comercial`, `vendedor`, `marketing`, `logistica`, `cliente` (distribuidor), `groomer`.

Permissões granulares em `utils/permissions.js` (`ROLE_PERMISSIONS` + sobrescritas por usuário). Admin tem todas. Logística opera com conta compartilhada + **PIN de operador** (`OperadorLogistica`, token de contexto de 15 min).

Nova permissão: `privacidade` (módulo Privacidade e LGPD). Só o admin a possui por padrão; pode ser delegada individualmente.

## 1.4 Autenticação antes da mudança

- JWT HS256 (8 h), guardado no `localStorage` do navegador; sem refresh token.
- Revogação apenas por `tokenVersion` (incrementado quando o admin edita o usuário).
- Sem sessões, sem 2FA, sem recuperação de senha, sem verificação de e-mail.
- Login: resposta genérica, mas tempo de resposta diferente para e-mail inexistente (sem comparação bcrypt) — corrigido.
- `ultimoLogin` era atribuído mas não existia no schema (nunca era salvo) — corrigido.
- Limite de tentativas apenas em memória, por instância.

## 1.5 Privacidade antes da mudança

- Nenhuma página de privacidade, termos, cookies ou banner.
- Nenhum registro de aceite.
- Formulário público do Natal com caixa "Declaro que as informações são verdadeiras e autorizo o uso destes dados…", sem aviso de privacidade.
- Nenhum analytics ou cookie próprio. Armazenamento local: `token`, `usuario`, `atualpet:sidebar:grupos:*`, `atualpet:pedidos-atualizados`. Recursos externos: Google Fonts, Cloudinary, API do YouTube (player dos treinamentos, carregado sem consentimento).

## 1.6 Riscos considerados na implementação

| Risco | Mitigação adotada |
|---|---|
| Bloquear todos os usuários ao publicar o aceite | Aceite obrigatório nasce **desligado**; ativação pelo painel com reautenticação; interruptor `ACEITE_OBRIGATORIO_DESATIVADO` |
| Quebrar operadores por PIN, webhooks e formulários públicos | Bloqueio só ocorre dentro de `proteger`; rotas públicas, `/health/*` e o formulário do Natal não passam por ele |
| Consumir a franquia gratuita da Resend | Contadores no MongoDB (todas as instâncias), reserva para e-mails críticos, limites por e-mail/IP/conta |
| Tokens antigos sem sessão | Aceitos durante a transição (máx. 8 h); revogáveis via `tokenVersion`; `SESSAO_EXIGIR_ID=true` encerra a transição |
| Índices não criados em produção (`MONGO_AUTO_INDEX=false`) | Novos modelos incluídos em `npm run db:create-indexes` |
| Campanha Natal em andamento | Nenhuma regra, cupom, saldo, numeração ou link alterado; apenas aviso de privacidade no formulário |

## 1.7 Plano executado

1. Infraestrutura de e-mail (serviço central, provedor Resend substituível, franquia distribuída).
2. Segurança da conta (recuperação/alteração de senha, verificação/alteração de e-mail, sessões, 2FA).
3. Documentos legais versionados, aceite obrigatório no backend, minutas.
4. Privacidade/LGPD: solicitações, exportação, consentimentos, encerramento de conta, painel admin.
5. Frontend: telas públicas, Minha conta, tela de atualização, painel admin, aviso de privacidade.
6. Auditoria, testes, documentação e preparação de publicação.
