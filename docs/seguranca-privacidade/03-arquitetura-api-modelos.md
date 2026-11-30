# 3. Arquitetura, API e modelagem

## 3.1 Visão geral

```
Navegador ──HTTPS──> Vercel (SPA React)
    │                      
    └──HTTPS (JWT Bearer)──> Cloud Run (Express)
                               ├─ proteger: JWT + sessão + pendências (aceite / 2FA / e-mail)
                               ├─ services/contaService      (senha, e-mail, 2FA, reautenticação)
                               ├─ services/sessaoService     (sessões revogáveis)
                               ├─ services/documentoLegalService (versões, aceites, requisitos com cache 30 s)
                               ├─ services/privacidadeService (titulares, exportação, encerramento)
                               ├─ services/email/*           (serviço central + provedor Resend/memória)
                               └─ services/limiteDistribuidoService (contadores atômicos no MongoDB)
                                        │
                                        └──> MongoDB Atlas          └──> Resend API (HTTPS)
```

- `backend/src/app.js` passou a criar o app Express (o `server.js` só sobe a porta), o que permite testes HTTP reais.
- Todos os limites sensíveis existem em duas camadas: memória (por instância, como antes) e MongoDB (compartilhada entre instâncias).

## 3.2 Sessões e JWT

- Login cria `Sessao` e emite JWT com `sid`. `proteger` valida JWT, `tokenVersion`, sessão (não revogada, não expirada, do mesmo usuário) e pendências.
- Tokens sem `sid` (emitidos antes da implantação) continuam válidos até expirar (8 h), sujeitos ao aceite obrigatório; `SESSAO_EXIGIR_ID=true` passa a recusá-los.
- Tokens com `purpose` (desafio de 2FA, contexto do operador logístico) nunca valem como acesso.
- Revogação: logout, encerrar sessão, encerrar outras (incrementa `tokenVersion` e reemite token da sessão atual), alteração/redefinição de senha, alteração de e-mail, edição administrativa, remoção de 2FA pelo admin, encerramento de conta.

## 3.3 Rotas novas

### Autenticação (`/api/auth`)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/me` | Agora inclui `pendencia`, `pendencias`, `mfaAtivo`, `emailVerificado` (livre de pendências) |
| POST | `/login` | Cria sessão; com 2FA devolve `{ mfaObrigatorio, desafio }` |
| POST | `/login/2fa` | `{ desafio, codigo }` (TOTP ou código de recuperação) |
| POST | `/logout` | Revoga a sessão atual |
| POST | `/senha/esqueci` | Resposta genérica 202, tempo mínimo de 1,2 s |
| POST | `/senha/validar-token` | Valida sem consumir |
| POST | `/senha/redefinir` | `{ token, novaSenha, confirmacaoSenha }` |
| POST | `/email/verificar` | `{ token }` |
| POST | `/email/confirmar-alteracao` | `{ acao: "novo" \| "antigo", token }` |
| POST | `/email/cancelar-alteracao` | `{ token }` |

### Minha conta (`/api/conta`) — autenticadas

Livres de pendência (regularização/direitos): `GET /perfil`, `POST /email/verificacao`, `POST /2fa/iniciar`, `POST /2fa/confirmar`, `GET /documentos/pendentes`, `GET|POST /aceites`, `GET|POST /consentimentos`, `GET|POST /privacidade/solicitacoes`, `POST /privacidade/solicitacoes/:id/cancelar`, `GET /privacidade/exportacao`.

Sujeitas a pendências: `PATCH /perfil`, `POST /senha`, `POST /email`, `DELETE /email/alteracao`, `GET /sessoes`, `DELETE /sessoes/:id`, `POST /sessoes/encerrar-outras`, `GET /seguranca/eventos`, `POST /2fa/desativar`, `POST /2fa/codigos-recuperacao`, `GET|POST /encerramento`.

### Públicas

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/public/legal/documentos` | Situação de cada documento |
| GET | `/api/public/legal/documentos/:tipo` | Versão vigente (404 `DOCUMENTO_EM_ELABORACAO` se não houver) |
| GET | `/api/public/legal/documentos/:tipo/versoes[/:versao]` | Histórico de versões publicadas |
| GET | `/api/public/privacidade/canal` | Categorias e e-mail do canal |
| POST | `/api/public/privacidade/solicitacoes` | Solicitação sem conta (confirmação por e-mail, campo-isca, limites) |
| POST | `/api/public/privacidade/solicitacoes/confirmar` | `{ token }` |

### Administração (`/api/admin/privacidade`, permissão `privacidade`)

`GET /resumo`, `GET /aceites/usuarios`, `GET /aceites/exportacao` (CSV com proteção contra fórmula), `GET /usuarios/:id/aceites`, `GET|POST /documentos`, `GET|PATCH|DELETE /documentos/:id`, `POST /documentos/:id/publicar` (reautenticação + "PUBLICAR"), `POST /documentos/comunicar`, `GET|PUT /configuracao` (reautenticação), `GET /solicitacoes`, `GET|PATCH /solicitacoes/:id`, `GET /solicitacoes/:id/encerramento/previa`, `POST /solicitacoes/:id/encerramento` (reautenticação + "ENCERRAR CONTA"), `GET /consentimentos`, `GET /eventos`, `GET /emails`, `POST /usuarios/:id/2fa/redefinir` (também exige `usuarios`).

## 3.4 Entidades novas

| Modelo (coleção) | Campos principais | Índices |
|---|---|---|
| `Sessao` (`sessoes`) | usuarioId, criadaEm, ultimoUsoEm, expiraEm, revogadaEm, motivoRevogacao, navegador, sistema, dispositivo, ip, mfa | usuarioId+revogadaEm+expiraEm; TTL `expurgarEm` |
| `TokenSeguranca` (`tokens_seguranca`) | tipo, usuarioId, referenciaId, tokenHash, dados, expiraEm, usadoEm, invalidadoEm | **único** tokenHash; TTL |
| `ContadorUso` (`contadores_uso`) | _id (chave), count, expiraEm | TTL |
| `EmailEnvio` (`emails_envios`) | chaveIdempotencia, tipo, prioridade, destinatarioHash/Mascarado, status, tentativas, erroCodigo | **único** chaveIdempotencia; TTL |
| `EventoSeguranca` (`eventos_seguranca`) | tipo, categoria, usuarioId, atorId, em, ip, dispositivo, detalhes | usuarioId+em; TTL; atualização bloqueada |
| `DocumentoLegal` (`documentos_legais`) | tipo, versao, titulo, conteudo, resumoAlteracoes, status, ordem, hashConteudo, exigeNovoAceite, publicadoEm, vigenciaEm | **único** tipo+versao; **único** tipo+ordem; publicado imutável |
| `AceiteDocumento` (`aceites_documentos`) | usuarioId, documentoId, tipoDocumento, versao, ordem, hashDocumento, manifestacao, origem, registradoEm, sessaoId, ip, dispositivo | **único** usuarioId+documentoId; imutável |
| `Consentimento` (`consentimentos`) | usuarioId, finalidade, concedido, versaoTexto, origem, registradoEm | histórico imutável |
| `SolicitacaoTitular` (`solicitacoes_titulares`) | protocolo, origem, usuarioId, solicitante, identidadeVerificada, categoria, descricao, status, abertaEm, prazoEm, prazoTipo, responsavelId, resposta, historico | **único** protocolo; TTL para não confirmadas |
| `ContadorProtocolo`, `ConfiguracaoPrivacidade` | sequência anual; aceite obrigatório e perfis | — |

Campos novos em `Usuario`: `ultimoLogin`, `emailVerificadoEm`, `senhaAlteradaEm`, `alteracaoEmail`, `mfa` (segredos com `select: false`), `aceitesVigentes`, `encerradaEm`. Migração de dados: **nenhuma** (campos ausentes = sem verificação, sem aceite, sem 2FA).

## 3.5 Variáveis de ambiente e feature flags

Ver `backend/.env.example`. Principais:

| Variável | Padrão | Efeito |
|---|---|---|
| `EMAIL_ENABLED` | `false` | Liga o envio real |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO` | — | Obrigatórias com e-mail ligado |
| `APP_PUBLIC_URL` | prod: `https://centralatualpet.com.br` | Base de todos os links |
| `EMAIL_LIMITE_DIARIO` / `EMAIL_LIMITE_MENSAL` | 100 / 3000 | Franquia (UTC) |
| `EMAIL_RESERVA_CRITICA_PCT` | 20 | Parte reservada a e-mails críticos |
| `MFA_ENCRYPTION_KEY` | — | Sem ela, 2FA indisponível |
| `MFA_OBRIGATORIO_PERFIS` | vazio | Ex.: `admin` |
| `SESSAO_EXIGIR_ID` | `false` | Recusa tokens sem sessão |
| `ACEITE_OBRIGATORIO_DESATIVADO` | `false` | Interruptor de emergência |
| `EXIGIR_EMAIL_VERIFICADO` | `false` | Bloqueio por e-mail não verificado |
| `SENHA_VERIFICAR_VAZAMENTO` | `false` | Consulta k-anonimato à Pwned Passwords |

Ativação do aceite obrigatório: painel **Privacidade e LGPD › Configuração** (com reautenticação).
