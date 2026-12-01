# 14. Decisão de arquitetura: armazenamento do token de acesso

Status: **proposta — não implementada nesta branch** (decisão consciente para evitar regressão na autenticação em produção).

## Contexto

- Frontend: Vercel (`centralatualpet.com.br`, `www.` e `atualpetpedidos.vercel.app`).
- Backend: Cloud Run (`*.run.app` ou domínio próprio), chamado por `VITE_API_URL`.
- Hoje o JWT (8 h) fica no `localStorage` e vai no cabeçalho `Authorization: Bearer`.

## Riscos do modelo atual

| Risco | Situação |
|---|---|
| XSS rouba o token do `localStorage` | Mitigado: React escapa conteúdo, nenhum `dangerouslySetInnerHTML` no código (OpenGrep), documentos legais renderizados sem HTML bruto, CSP na API. Falta CSP no frontend |
| Token roubado usado em outro dispositivo | Mitigado: sessões revogáveis (`sid`), encerramento remoto, revogação em troca de senha/e-mail/permissões, validade de 8 h, 2FA |
| CSRF | Não se aplica: o token não é enviado automaticamente pelo navegador |

## Alternativa avaliada: cookie `HttpOnly; Secure; SameSite`

Requisitos para funcionar com segurança:

1. **Mesmo site** entre frontend e API: publicar a API em `api.centralatualpet.com.br` (domínio personalizado no Cloud Run ou balanceador). Com a API em `*.run.app`, o cookie seria de terceiros e navegadores (Safari/ITP, Chrome) o bloqueariam.
2. Cookie `__Host-` não pode ter `Domain`; para ser enviado de `centralatualpet.com.br` para `api.centralatualpet.com.br` seria `Domain=centralatualpet.com.br; Secure; HttpOnly; SameSite=Lax` (sem prefixo `__Host-`).
3. **Proteção CSRF**: token sincronizador (double-submit em cabeçalho `X-CSRF-Token`) em toda rota de escrita, além de `SameSite` e verificação de `Origin`.
4. CORS com `credentials: true` restrito às origens oficiais; a origem `atualpetpedidos.vercel.app` não compartilharia o cookie (outro site).
5. Logout limpando o cookie; renovação de sessão no servidor.

## Impacto

- Alterações em todos os pontos do frontend que leem `localStorage.token` (axios, guardas de rota, login, 2FA, sessões).
- Mudança de DNS (subdomínio `api`) e configuração de domínio no Cloud Run — exige sua autorização.
- Período de convivência dos dois modelos (cabeçalho e cookie) para não deslogar ninguém na publicação.

## Decisão

Manter o modelo atual nesta entrega (com as mitigações já implementadas) e tratar a migração como **projeto separado**, com:
1. domínio `api.centralatualpet.com.br`;
2. CSP no frontend (primeiro em `Report-Only`);
3. implementação do cookie + CSRF atrás de uma flag, com convivência e testes E2E.
