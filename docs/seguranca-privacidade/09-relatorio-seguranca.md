# 9. Relatório de segurança

Data: 30/11/2026. Escopo: código da branch `feat/security-privacy-lgpd`, dependências e histórico Git. Referências: OWASP Top 10 (2021), OWASP API Security Top 10 (2023), ASVS 5.0, Cheat Sheets (Authentication, Forgot Password, Session Management, MFA, Mass Assignment, NoSQL Injection).

> A ausência de alertas em ferramentas não garante segurança. Nenhum teste ativo foi executado contra produção.

## 9.1 Ferramentas

| Ferramenta | Situação |
|---|---|
| `npm audit` (backend e frontend) | **Executado**. Corrigido com `npm audit fix` (sem mudanças de versão maior) |
| Varredura de segredos | Executada com `git grep`/`git log -G` (padrões de URI Mongo, chaves Resend/AWS, chaves privadas, `JWT_SECRET=`). Gitleaks **não instalado** |
| OpenGrep / Semgrep | **Não instalado** no ambiente. Revisão manual equivalente das regras de injeção, autorização e segredos |
| OWASP ZAP | **Não instalado** (Docker disponível; baixar a imagem exige sua autorização). Proposta: rodar ZAP baseline contra a homologação local (`npm run homolog:natal`) |
| Testes de segurança automatizados | **41 testes novos** (autenticação, tokens, sessões, 2FA, BOLA, mass assignment, aceite, LGPD, e-mail) |

## 9.2 Achados

### Crítica

| ID | Achado | Evidência | Situação |
|---|---|---|---|
| C-1 | `backend/.env` com `MONGO_URI` (usuário `atualpet_admin`) e `JWT_SECRET` versionado no histórico do GitHub (commits `1185151`, removido em `31655b6`, 16/06/2026) | `git show 1185151 --stat` | **Pendente**. Valores diferem dos atuais locais (comparação por hash), mas é preciso confirmar no Atlas que o usuário/senha antigos não existem mais. Se o repositório for público ou já foi, considerar reescrita do histórico (decisão sua) |
| C-2 | Dependências com vulnerabilidade crítica: `proxy-addr` (falsificação de IP com `trust proxy`, afeta limites por IP), `mongoose` | `npm audit` | **Corrigido** (`npm audit fix`; mongoose 9.13.1) |

### Alta

| ID | Achado | Situação |
|---|---|---|
| A-1 | Sem recuperação de senha nem revogação de sessão individual | **Corrigido** (fluxo completo, sessões revogáveis) |
| A-2 | Enumeração de contas pelo tempo de resposta do login (bcrypt só quando a conta existia) | **Corrigido** (hash fictício, tempo constante) |
| A-3 | Limite de tentativas de login apenas por IP e por instância | **Corrigido** parcialmente: + limite por conta compartilhado entre instâncias (20/15 min). O limite geral continua por instância |
| A-4 | `multer`, `body-parser`, `qs`, `compression` com DoS conhecidos; frontend `axios`, `vite`, `react-router`, `follow-redirects` | **Corrigido** (`npm audit fix`) |
| A-5 | JWT no `localStorage` (exposto a XSS) | **Pendente — mudança profunda**. Proposta: cookie `HttpOnly; Secure; SameSite=Strict` em um subdomínio de API do mesmo site (ex.: `api.centralatualpet.com.br`) + proteção CSRF. Impacto: alteração do cliente HTTP, CORS e deploy. Mitigações já presentes: sessões revogáveis, 8 h de validade, React escapa conteúdo, CSP na API |
| A-6 | Administrador podia trocar e-mail/senha de qualquer usuário sem aviso ao titular | **Mitigado**: aviso por e-mail ao endereço anterior, remoção da verificação, revogação de sessões e evento auditado. Recomenda-se usar "Esqueci minha senha" em vez de definir senha |

### Média

| ID | Achado | Situação |
|---|---|---|
| M-1 | Player do YouTube carregado sem consentimento | **Corrigido** (bloqueio prévio + escolha registrada) |
| M-2 | Sem cabeçalhos de segurança no frontend (Vercel) | **Corrigido** parcialmente (`nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `COOP`). CSP do frontend **pendente**: testar em `Content-Security-Policy-Report-Only` com Google Fonts, Cloudinary, YouTube e a URL da API |
| M-3 | API sem CSP e sem `Cache-Control` em respostas sensíveis | **Corrigido** (`default-src 'none'` na API; `no-store` em auth/conta/privacidade) |
| M-4 | Query strings: o parser "simple" do Express 5 aceita parâmetros repetidos como array; alguns filtros usam `req.query` diretamente | **Pendente (baixo impacto)**: operadores `$` não chegam (strings), mas arrays viram comparação por inclusão. Recomenda-se normalizar `String(req.query.x)` nas rotas de listagem |
| M-5 | Campo `ultimoLogin` não existia no schema (nunca era salvo) | **Corrigido** |
| M-6 | Pasta estática `/uploads` (legado) servida pela API | **Pendente**: confirmar se ainda é usada; se não, remover |
| M-7 | Fontes carregadas do Google Fonts (IP do usuário enviado ao Google) | **Pendente**: hospedar as fontes localmente |

### Baixa / Informativa

| ID | Achado | Situação |
|---|---|---|
| B-1 | Senha mínima do cadastro continua 8 caracteres (alteração/redefinição exigem 10) | Pendente: alinhar após comunicar |
| B-2 | `nodemon` (dev) com 2 vulnerabilidades moderadas | Pendente: exige versão maior; não vai para produção |
| B-3 | Bundle do frontend com 924 kB (aviso do Vite) | Informativo: dividir por rota com `import()` |
| I-1 | Isolamento entre distribuidores: rotas internas usam `proteger` + permissões; testes existentes e novos cobrem BOLA em pedidos, sessões e solicitações | Sem achado novo |
| I-2 | NoSQL injection: corpo sanitizado (`$` e `.` removidos); novos endpoints validam tipos (tokens por regex, ids por `ObjectId`, campos por lista permitida) | Sem achado |
| I-3 | Prototype pollution: `__proto__`, `constructor`, `prototype` removidos do corpo | Sem achado |
| I-4 | Host header injection / open redirect: links usam só `APP_PUBLIC_URL`; não há redirecionamento por parâmetro | Sem achado |
| I-5 | Mass assignment: `PATCH /conta/perfil` com lista permitida por perfil (teste cobre `tipo`, `cnpj`, `permissoes`, `tabelaPrecoId`, `email`) | Sem achado |
| I-6 | CSV injection na exportação de auditoria | Prevenido (prefixo `'`) |

## 9.3 Controles implementados (resumo)

Tokens de 256 bits com hash SHA-256, uso único atômico, expiração e invalidação do link anterior; link em fragmento (`#token=`) e consumo só por POST; reautenticação para operações críticas; 2FA TOTP com segredo AES-256-GCM, proteção contra reutilização do código e códigos de recuperação com hash; limites distribuídos por IP, conta, destinatário e operação; franquia de e-mail com reserva crítica; eventos de segurança imutáveis; documentos e aceites imutáveis (hooks no schema); CSP e `no-store` na API.

## 9.4 Riscos remanescentes

- Limite geral de requisições ainda por instância (mitigado pelos limites distribuídos nas rotas sensíveis).
- Envio de e-mail dentro da requisição: com CPU limitada do Cloud Run após a resposta, um envio lento da recuperação de senha pode atrasar (a resposta já saiu). Monitorar "pendente" em E-mails.
- Sem rotina automática para retenção de pedidos, aceites e campanha (documento 5).
