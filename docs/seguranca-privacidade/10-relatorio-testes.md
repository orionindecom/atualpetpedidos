# 10. Relatório de testes

Data: 30/11/2026. Sem dados pessoais reais: banco em memória (`mongodb-memory-server`), provedor de e-mail em memória, contas fictícias.

## 10.1 Resultados

| Suíte | Comando | Resultado |
|---|---|---|
| Backend (completa, inclui regressão comercial, logística e Natal) | `cd backend && npm test` | **679/679** (638 anteriores + 41 novos) |
| Frontend | `cd frontend && npm test` | **287/287** |
| Lint frontend | `npx eslint src` | sem erros |
| Build frontend | `npm run build` | ok |
| Dependências | `npm audit` | backend: 2 moderadas (nodemon, dev); frontend: 0 |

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
