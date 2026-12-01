# 11. Homologação, publicação e rollback

> Nada foi publicado. A publicação depende da sua aprovação expressa.

## 11.1 Checklist de homologação

- [ ] `npm test` no backend (679) e no frontend (287) verdes.
- [ ] `npm run homolog:natal` + frontend local; caixa de e-mails em `http://127.0.0.1:5001`.
- [ ] Login de todos os perfis (admin, comercial, vendedor, marketing, logística + PIN, cliente, groomer).
- [ ] Recuperação de senha, alteração de senha, alteração de e-mail (conta comum e admin), verificação.
- [ ] 2FA: ativar, entrar com código, código de recuperação, desativar.
- [ ] Sessões: listar, encerrar uma, encerrar as outras, sair.
- [ ] Documentos: criar da minuta, editar, pré-visualizar, publicar (texto fictício), nova versão com/sem novo aceite.
- [ ] Aceite obrigatório: ativar só para `cliente`, conferir bloqueio e liberação; desativar.
- [ ] Solicitação LGPD pública (confirmação por e-mail) e pela conta; atendimento no painel.
- [ ] Encerramento de conta de teste (com e sem pedidos em andamento).
- [ ] Fluxos comerciais: catálogo, novo pedido, aprovação, separação, conferência, faturamento, envio, entrega, PDFs.
- [ ] Natal: formulário público por link do distribuidor, gestão, exportação, aviso de privacidade visível.
- [ ] Celular: login, Minha conta, tela de atualização, formulário do Natal.

## 11.2 Plano de publicação (ordem)

1. **Backup**: snapshot/backup on-demand do cluster Atlas (painel Atlas) e anotar a revisão atual do Cloud Run e o deploy atual da Vercel.
2. **Segredos**: criar `atualpet-resend-api-key` e `atualpet-mfa-encryption-key` (documento 4) — ou publicar primeiro com `EMAIL_ENABLED=false` e sem `MFA_ENCRYPTION_KEY` (2FA fica indisponível, sem erro).
3. **Variáveis**: `EMAIL_ENABLED=true`, `EMAIL_FROM=Central Atual Pet <no-reply@mail.centralatualpet.com.br>`, `APP_PUBLIC_URL=https://centralatualpet.com.br`, `PRIVACIDADE_EMAIL_CONTATO`, `SUPORTE_EMAIL_CONTATO`; segredos `RESEND_API_KEY=atualpet-resend-api-key:latest` e `MFA_ENCRYPTION_KEY=atualpet-mfa-encryption-key:latest` (já criados). **Não** definir `HOMOLOG_SEM_LIMITES` nem `RETENCAO_EXECUCAO_HABILITADA`.
3b. **Índices**: `CONFIRM_INDEX_CREATION=true INDEX_MODELS=Sessao,TokenSeguranca,ContadorUso,EmailEnvio,EventoSeguranca,DocumentoLegal,AceiteDocumento,Consentimento,SolicitacaoTitular,BloqueioRetencao npm run db:create-indexes` (só cria; não altera dados).
4. **Backend** primeiro (`privado/deploy/3-publicar-backend.sh`, com as novas variáveis), sem tráfego (`--no-traffic`), testar `/health/ready`, login e `/api/public/legal/documentos` pela URL da revisão; depois promover.
5. **Frontend**: merge na `main` (a Vercel publica sozinha).
6. **Verificação pós-publicação**: login de cada perfil, operação por PIN, formulário do Natal, Minha conta, painel LGPD.
7. **Ativação controlada** (dias depois, com documentos validados): publicar Termos e Política, comunicar usuários, ativar aceite obrigatório começando por um perfil.
8. **2FA**: ativar para admins por adoção voluntária; depois `MFA_OBRIGATORIO_PERFIS=admin`.
9. **Transição de tokens**: após 8 h da publicação, opcionalmente `SESSAO_EXIGIR_ID=true`.

Feature flags que nascem desligadas: e-mail (`EMAIL_ENABLED`), aceite obrigatório (painel), 2FA obrigatório, verificação obrigatória de e-mail, exigência de sessão, verificação de vazamento de senha.

## 11.3 Compatibilidade

- Sem migração de dados e sem remoção de campos. Usuários antigos seguem entrando normalmente.
- Tokens emitidos antes da publicação continuam válidos até expirar.
- Rollback do backend é seguro: a versão anterior ignora os campos e coleções novos.

## 11.4 Rollback

| Situação | Ação |
|---|---|
| Aceite obrigatório bloqueando indevidamente | Painel › Configuração › desmarcar; ou `ACEITE_OBRIGATORIO_DESATIVADO=true` (nova revisão) |
| Problema com e-mails | `EMAIL_ENABLED=false` |
| 2FA obrigatório travando admins | remover `MFA_OBRIGATORIO_PERFIS`; redefinir 2FA de um admin por outro admin |
| Falha geral do backend | Promover a revisão anterior do Cloud Run (`privado/deploy/4-promover-e-rollback.sh rollback` ou console) |
| Falha do frontend | Vercel › Deployments › Promote do deploy anterior |
| Dados | Não é necessário restaurar: coleções novas podem permanecer. Restaurar backup só em incidente de dados |

Atenção: usuários que ativaram 2FA ficarão sem a exigência do segundo fator se o backend voltar para a versão anterior (a versão antiga não conhece o 2FA). Os segredos permanecem cifrados no banco.
