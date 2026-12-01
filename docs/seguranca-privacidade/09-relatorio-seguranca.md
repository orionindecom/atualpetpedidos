# 9. Relatório de segurança

Atualizado em 30/11/2026. Escopo: branch `feat/security-privacy-lgpd`, dependências, histórico Git e homologação local. Referências: OWASP Top 10 (2021), OWASP API Security Top 10 (2023), ASVS 5.0, Cheat Sheets (Authentication, Forgot Password, Session Management, MFA, Password Storage, Mass Assignment, NoSQL Injection), NIST SP 800-63B-4.

> A ausência de alertas em ferramentas não garante segurança. Nenhum teste ativo foi executado contra produção; nenhuma credencial de produção foi alterada.

## 9.1 Ferramentas e resultados

| Ferramenta | Como | Resultado |
|---|---|---|
| **Gitleaks 8.30.1** | binário oficial (checksum conferido), regras padrão + `.gitleaks.toml`, `--log-opts=--all` (todas as branches e refs) | 2 achados reais (C-1). Regras padrão não detectavam a URI do Mongo — regras próprias adicionadas. Commits da branch (`main..HEAD`): **nenhum segredo** |
| **OpenGrep 2.1.0** | binário oficial (digest conferido), regras `opengrep-rules` (javascript/express, jsonwebtoken, lang, react, browser, node-crypto, generic/secrets) + `seguranca/opengrep/regras-central.yml` | 72 achados → 3 verdadeiros (corrigidos: M-8, M-9, B-4), demais falsos positivos (9.3) |
| **OWASP ZAP 2.17.1** | sem Docker (Docker Desktop não iniciou o motor): ZAP multiplataforma + Java Temurin 21 portátil, checksums conferidos. Automation Framework contra a homologação **local** (`npm run homolog:natal`, banco em memória), autenticado como anônimo, distribuidor, comercial, logística e admin; 54 requisições-semente; varredura ativa de 9 min 51 s | 1ª rodada: 1 alto (falso positivo, mas endurecido — A-7), 1 médio (HTTP local), 1 informativo. 2ª rodada após a correção: ver 9.4 |
| **npm audit** | backend e frontend | backend: 2 moderadas no `nodemon` (desenvolvimento); frontend: 0 |
| **Testes de segurança** | `node --test` (HTTP real + MongoDB em memória) | 74 testes novos em `segurancaPrivacidade`, `emailResiliencia`, `autenticacaoAuditoria`, `retencao` |

Para a varredura, os limites de requisição foram liberados **somente** na homologação local (`HOMOLOG_SEM_LIMITES=true`, ignorado em produção e com banco não local — teste dedicado). Os limites são cobertos por testes próprios.

## 9.2 Achados

### Crítica

| ID | Achado | Situação |
|---|---|---|
| C-1 | `backend/.env` (16/06/2026) com `MONGO_URI` (usuário `atualpet_admin`) e `JWT_SECRET` no histórico do repositório **público**. Produção usa o **mesmo usuário e cluster**, com senha diferente; JWT diferente. 14 pacotes privados de deploy no GCS e imagens até `00016-kfb` têm `.env` | **Pendente de autorização** — procedimento no documento 13 |
| C-2 | `proxy-addr` (falsificação de IP com `trust proxy`) e `mongoose` | Corrigido (`npm audit fix`) |

### Alta

| ID | Achado | Situação |
|---|---|---|
| A-1 | Sem recuperação de senha nem revogação de sessão | Corrigido |
| A-2 | Enumeração de contas pelo tempo do login | Corrigido (hash fictício de mesmo custo) |
| A-3 | Limite de login só por IP e por instância | Corrigido (limite por conta distribuído) |
| A-4 | DoS em `multer`, `body-parser`, `qs`, `compression`; frontend `axios`, `vite`, `react-router` | Corrigido |
| A-5 | JWT no `localStorage` | **Pendente — decisão documentada** (documento 14) |
| A-6 | Admin alterava e-mail/senha de usuário sem aviso | Mitigado (aviso, revogação, auditoria) |
| A-7 | ZAP: "SQL Injection" em `GET /admin/privacidade/solicitacoes?status=` | **Falso positivo** (MongoDB, valor comparado com lista fixa; o valor desconhecido caía no filtro padrão e a resposta diferente enganou a regra booleana). Endurecido: valores desconhecidos de `status`/`categoria` agora retornam 400 (teste dedicado) |
| A-8 | bcrypt truncava senhas acima de 72 bytes em silêncio | Corrigido (pré-hash SHA-256 só acima de 72 bytes; compatível com hashes antigos e com rollback) |
| A-9 | Desafio de 2FA podia ser reutilizado (com outro código) dentro de 5 min | Corrigido (uso único por `jti`) |

### Média

| ID | Achado | Situação |
|---|---|---|
| M-1 | YouTube carregado sem consentimento | Corrigido |
| M-2 | Sem cabeçalhos de segurança na Vercel | Corrigido parcialmente (CSP pendente) |
| M-3 | API sem CSP / `Cache-Control` em respostas sensíveis | Corrigido |
| M-4 | Parâmetros de query repetidos viram array | Baixo impacto (sem operadores); validação estrita aplicada nas rotas novas |
| M-5 | `ultimoLogin` nunca era salvo | Corrigido |
| M-6 | Pasta `/uploads` legada | Pendente |
| M-7 | Google Fonts envia IP ao Google | Pendente |
| M-8 | AES-GCM do 2FA sem tamanho de tag fixo (OpenGrep) | Corrigido (`authTagLength: 16`) |
| M-9 | `shell: true` em script de teste com entrada de ambiente (OpenGrep) | Corrigido (validação estrita das entradas) |
| M-10 | Senha mínima de 8/10 caracteres e regras diferentes entre cadastro, admin e recuperação | Corrigido (política única de 15) |
| M-11 | Recuperação administrativa de 2FA só pela API | Corrigido (interface + proteções para contas privilegiadas) |
| M-12 | ZAP: "HTTP Only Site" | Ambiente local; produção em HTTPS com HSTS |

### Baixa / Informativa

| ID | Achado | Situação |
|---|---|---|
| B-2 | `nodemon` (dev) | Pendente (versão maior) |
| B-3 | Bundle de ~930 kB | Informativo |
| B-4 | Acesso dinâmico a template por chave (OpenGrep) | Corrigido (`Object.hasOwn`) |
| B-5 | DMARC `p=none` sem `rua` | Recomendação de DNS (documento 12) |
| B-6 | ZAP: cabeçalho `X-Powered-By: Express` | Corrigido (`app.disable("x-powered-by")` + teste) |
| I-1 | ZAP: fuzzer de User-Agent sem diferença relevante | Informativo |
| I-2 | Enumeração no cadastro público ("e-mail já cadastrado") | Risco aceito do fluxo B2B existente; limitado por IP |

## 9.3 Falsos positivos do OpenGrep (justificativa)

- `detect-non-literal-regexp` / regra própria de regex (14): todas as entradas passam por `escapeRegex`/`escaparRegex`.
- `detected-bcrypt-hash` em `contaService.js`: hash fictício de texto público, usado para igualar o tempo do login.
- `jwt-decode` em `sessaoService.js`: lê `exp` de um token recém-assinado pelo próprio servidor (não é autorização).
- `log-de-segredo` (7): mensagens sem valores (nomes de variáveis em scripts operacionais).
- `html-in-template-string` (4): valores escapados (`escaparHtml`).
- `express-data-exfiltration`: `Object.assign` com campos já validados por lista.
- `unsafe-formatstring`, `missing-template-string-indicator`, `no-replaceall`, `no-stringify-keys`, `insecure-object-assign` (scripts): estilo ou scripts operacionais sem entrada externa.

## 9.4 Segunda rodada do ZAP

Após a correção de A-7: SQL Injection não reaparece. Novo alerta baixo `X-Powered-By: Express` (B-6) corrigido. Restam apenas "HTTP Only Site" (ambiente local) e o fuzzer informativo. Nenhum alerta alto ou crítico.

## 9.5 Riscos remanescentes

- C-1 até a rotação e revogação.
- Token em `localStorage` (A-5) e ausência de CSP no frontend.
- Limite geral de requisições por instância (as rotas sensíveis têm limite distribuído).
- Envio de e-mail dentro da requisição: em interrupção da instância, o envio fica "falhou/interrompido" e o usuário precisa pedir de novo.
- Varreduras feitas em homologação local (Vite + Express); cabeçalhos da Vercel e o domínio de produção não foram varridos ativamente (proibido).
