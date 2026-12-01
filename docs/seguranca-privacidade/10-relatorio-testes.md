# 10. Relatório de testes

Data: 30/11/2026. Sem dados pessoais reais: banco em memória (`mongodb-memory-server`), provedor de e-mail em memória, contas fictícias.

## 10.1 Resultados (atualizado)

| Suíte | Comando | Resultado |
|---|---|---|
| Backend completo (regressão comercial, logística, Natal e segurança) | `cd backend && npm test` | **715/715** (638 originais + 77 novos) |
| Frontend | `cd frontend && npm test` | **287/287** |
| Lint / build frontend | `npx eslint src` / `npm run build` | sem erros / ok |
| Dependências | `npm audit` | backend: 2 moderadas (nodemon, dev); frontend: 0 |
| Gitleaks (todas as refs / commits da branch) | `.gitleaks.toml` | 2 achados reais no histórico antigo / **0 na branch** |
| OpenGrep | regras abertas + próprias | 72 achados, 3 verdadeiros corrigidos |
| OWASP ZAP autenticado (local) | Automation Framework | ver 10.6 |

Regressão do Natal Premiado 2026 incluída na suíte: `natalPremiado`, `natalCumulativo`, `natalMultiplosCupons`, `natalPublicoHttp`, `natalLinkDistribuidor`, `natalRevisao`, `natalTransicao`, `natalAtivacao`, `natalAlertaSincronizacao` (cadastro de pet shops, múltiplos cupons, saldos, ciclos, compras externas, links, cancelamentos, validação e painel) — todos verdes, sem alteração de regras.

## 10.2 Testes novos (`backend/test/segurancaPrivacidade.test.js`, HTTP real)

| Requisito | Teste |
|---|---|
| Recuperação válida; banco só com hash; validação não consome | "recuperação: e-mail válido recebe link…" |
| E-mail inexistente | "recuperação: e-mail inexistente recebe a mesma resposta…" |
| Contas suspensas, pendentes, reprovadas, encerradas | "recuperação: contas pendentes, reprovadas…" |
| Redefinição revoga sessões, notifica, sem login automático | "redefinição: válida revoga sessões…" |
| Token reutilizado, inválido (inclusive objeto `$ne`), expirado | "redefinição: token reutilizado, inválido e expirado…" |
| Invalidação do link anterior | "redefinição: novo pedido invalida o link anterior" |
| Uso simultâneo | "redefinição: uso simultâneo do mesmo token só tem um sucesso" (5 paralelos → 1 sucesso) |
| Tentativas excessivas | "recuperação: tentativas excessivas…" (6 pedidos → 3 e-mails) |
| Política de senha | "política de senha…" |
| Alteração com senha incorreta; revogação | "alteração de senha…" |
| Sessões, BOLA, logout | "sessões: lista identifica a atual…" |
| JWT anterior à implantação | "JWT anterior à implantação…", "aceite obrigatório: usuário antigo…" |
| Tokens de propósito não valem como acesso | "tokens de propósito específico…" |
| E-mail duplicado; confirmação do novo; conta privilegiada; cancelamento | "alteração de e-mail: …" (2 testes) |
| Verificação de e-mail e limite de reenvio; sem verificação retroativa | 2 testes |
| Falhas da Resend (transitória/permanente), idempotência | "e-mail: falhas transitórias…" |
| Limites de envio e reserva crítica | "e-mail: franquia diária…" |
| Ausência de configuração | "e-mail: desligado ou sem configuração…" |
| Templates (escape, texto, sem imagens) | "e-mail: templates…" |
| 2FA: ativação, duas etapas, reutilização, recuperação, força bruta, desativação, recuperação administrativa, obrigatório por perfil | 4 testes |
| Publicação imutável e versões | "documentos: publicação imutável…", minuta, bloqueio de `[[PENDENTE]]` |
| Aceite obrigatório de usuários antigos, burla pela API, imutabilidade | "aceite obrigatório: usuário antigo…" |
| Nova versão com/sem novo aceite | "aceite: nova versão…" |
| Interruptor de emergência | "aceite: interruptor de ambiente…" |
| Aceite de novos usuários | "aceite: novo cadastro registra…" |
| Formulários públicos não bloqueados | `/public/natal-2026/config` e `/health/live` dentro do teste de aceite |
| Solicitações LGPD (pública e da conta), prazos, isolamento, painel | 3 testes |
| Exportação sem segredos nem terceiros | "LGPD: exportação…" |
| Exclusão/anonimização, bloqueios, último admin | 2 testes |
| Permissões administrativas e CSV | "painel LGPD…" |
| Consentimentos | "consentimentos opcionais…" |
| Mass assignment | "perfil: usuário só altera campos permitidos" |

## 10.3 Ajustes em testes existentes (sem desativar)

- `backend/test/segurancaPrivacidade.test.js`: novo.
- `frontend/test/cadastro.test.js` e `groomer.test.js`: a asserção de texto do envio passou a aceitar `{ ...form, aceites: montarAceites(...) }` (mesmo endpoint, formulário completo + manifestações).
- Nenhum teste foi removido ou ignorado. O código de `Login.jsx` e `authController.js` foi mantido compatível com as asserções de contrato existentes.

## 10.4 Validação visual (homologação local, contas fictícias)

Fluxos percorridos no navegador (desktop 1366×900 e celular 375×812, sem rolagem horizontal):

- Login com aviso de privacidade (aceitar/recusar com o mesmo destaque) e link "Esqueci minha senha".
- Esqueci minha senha → mensagem genérica → link da caixa de homologação → token removido da URL → nova senha → confirmação.
- Painel Privacidade e LGPD (visão geral, documentos, editor com aviso de pendências e pré-visualização).
- Publicação de documentos fictícios + aceite obrigatório → distribuidor redirecionado à tela de atualização → aceite e ciência separados → acesso liberado.
- Minha conta › Segurança (QR do 2FA gerado no navegador), › Privacidade (histórico de aceites, tabela com rolagem própria no celular).
- Cadastro com as duas caixas (apenas na última etapa no celular).
- Páginas públicas: aviso da campanha ("em elaboração") e canal de privacidade.

Não validado visualmente: formulário público do Natal com link real de distribuidor (alteração restrita a um parágrafo de aviso; testes HTTP da campanha continuam verdes).

## 10.5 Não coberto

- Testes end-to-end automatizados de navegador (o projeto não possui Playwright configurado; scripts `frontend/scripts/verificar*UI.mjs` existentes não foram estendidos).
- Envio real pela Resend (sem credenciais).
- ZAP/OpenGrep/Gitleaks (não instalados).

## 10.6 Integração real com a Resend

| Teste | Resultado |
|---|---|
| Chave inválida contra a API real | `validation_error`, 1 tentativa, sem consumo de franquia |
| Chave salva com prefixo ("Bearer ") no Secret Manager | Detectado e corrigido (versão 2 só com a chave; versão 1 desativada); validação de formato na inicialização |
| 15 modelos enviados a destinatário autorizado | 15/15 entregues, sem spam (confirmado pelo destinatário) |
| Idempotência (mesma chave) | Não reenviado |
| Logo embutido (CID) | 2 envios de conferência entregues |
| Fluxo completo pela Central (homologação, `HOMOLOG_EMAIL_REAL_PARA`) | "Esqueci minha senha" → e-mail real → nova senha pela tela → login novo 200, senha antiga 401, link reutilizado 400, aviso "senha redefinida" entregue |
| Erros 429, 5xx, tempo esgotado, cota da Resend, concorrência, várias instâncias, interrupção e MongoDB indisponível | `test/emailResiliencia.test.js` (11 testes) |

Total de e-mails reais usados: 19 (de 100 por dia no plano gratuito).

## 10.7 OWASP ZAP

- Rodada 1 (9 min 51 s de varredura ativa, 5 perfis): 1 alto (falso positivo de SQL Injection no filtro `status`), 1 médio (HTTP local), 1 informativo.
- Correção: filtros recusam valores desconhecidos (400) — teste "filtros administrativos recusam valores desconhecidos".
- Rodada 2 (9 min 46 s, após a correção): **SQL Injection não reaparece**; 1 médio (HTTP local — produção usa HTTPS/HSTS), 1 baixo (`X-Powered-By: Express`, corrigido com `app.disable("x-powered-by")` + teste), 1 informativo (fuzzer de User-Agent).
- Nenhum alerta alto ou crítico restante. Relatórios HTML/JSON ficam fora do repositório (contêm tokens de homologação).

## 10.8 Validação visual (desktop 1366×900 e celular 375×812)

Telas novas desta etapa: Recuperação de 2FA (busca, marcação de conta privilegiada), Retenção (prazos vazios, execução desabilitada), Confirmação imediata em Minha conta. Sem rolagem horizontal; aba ativa passa a rolar para a vista no celular.
