# 4. Manual: Resend, DNS, Secret Manager e Cloud Run

> Os valores dos registros DNS **não** estão aqui: eles são gerados pela Resend no momento em que o domínio é adicionado. Não substitua registros existentes do domínio principal nem dos e-mails corporativos.

Fontes consultadas em 30/11/2026: resend.com/pricing, resend.com/docs (send-email, idempotency-keys, rate-limit, errors, domains, tracking, api-keys).

## 4.1 Limites do plano gratuito (confirmados)

- 3.000 e-mails/mês e **100 e-mails/dia** (dia em UTC, renova à meia-noite UTC).
- Até 3 domínios; retenção de 30 dias; 10 requisições/segundo por equipe.
- A Central controla a franquia por conta própria (contadores no MongoDB) e reserva 20% para e-mails críticos. Não há contratação automática de plano pago.

## 4.2 Configurar o domínio na Resend

1. Criar a conta da Atual Pet na Resend (responsável: [[definir]]).
2. **Domains › Add domain**: `mail.centralatualpet.com.br` (subdomínio exclusivo para transacionais).
3. A Resend exibirá os registros (tipicamente TXT para DKIM, TXT para SPF e MX no subdomínio de retorno, por padrão `send.mail.centralatualpet.com.br`). Copie **exatamente** os valores exibidos.
4. No provedor DNS de `centralatualpet.com.br`, **adicione** os registros (não altere os existentes). Se usar Cloudflare, deixe registros CNAME sem proxy.
5. Aguarde a verificação (geralmente até 15 min; pode levar até 72 h).
6. **Rastreamento:** mantenha *open tracking* e *click tracking* **desligados** (padrão da Resend). Não configure subdomínio de rastreamento.

## 4.3 DMARC (recomendado)

Após verificar SPF e DKIM, publique um DMARC para o subdomínio, começando em modo de observação, por exemplo:

```
Nome:  _dmarc.mail.centralatualpet.com.br
Tipo:  TXT
Valor: v=DMARC1; p=none; rua=mailto:[[e-mail que receberá relatórios]]
```

Depois de algumas semanas sem falhas, evolua para `p=quarantine`. Confirme a recomendação atual na página de DMARC da Resend antes de publicar.

## 4.4 Chave da API

1. **API Keys › Create**: nome `central-cloud-run-producao`, permissão **Sending access** (somente envio), restrita ao domínio `mail.centralatualpet.com.br`.
2. A chave aparece uma única vez. Não cole em chat, e-mail, Git, documentação ou logs.
3. Para homologação, crie outra chave (ou use `EMAIL_DESTINATARIOS_PERMITIDOS`) — fora de produção a Central só envia para destinatários permitidos.

## 4.5 Secret Manager e IAM

Projeto: `atualpet-b2b`, região `southamerica-east1`. Os comandos abaixo leem a chave do teclado, sem gravá-la no histórico:

```bash
read -rs RESEND_KEY && printf '%s' "$RESEND_KEY" | gcloud secrets create atualpet-resend-api-key \
  --project atualpet-b2b --replication-policy=automatic --data-file=- && unset RESEND_KEY
```

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))" | gcloud secrets create atualpet-mfa-encryption-key \
  --project atualpet-b2b --replication-policy=automatic --data-file=-
```

Conceda leitura **somente** à conta de serviço de execução do Cloud Run (a mesma dos segredos atuais):

```bash
gcloud secrets add-iam-policy-binding atualpet-resend-api-key --project atualpet-b2b \
  --member="serviceAccount:[[CONTA_DE_EXECUCAO]]" --role="roles/secretmanager.secretAccessor"
gcloud secrets add-iam-policy-binding atualpet-mfa-encryption-key --project atualpet-b2b \
  --member="serviceAccount:[[CONTA_DE_EXECUCAO]]" --role="roles/secretmanager.secretAccessor"
```

> A chave `MFA_ENCRYPTION_KEY` **não pode ser perdida nem trocada sem procedimento**: ela decifra os segredos de 2FA. Trocá-la exige que todos reconfigurem o 2FA.

## 4.6 Cloud Run

Variáveis comuns (não secretas):

```
APP_PUBLIC_URL=https://centralatualpet.com.br
EMAIL_ENABLED=true
EMAIL_FROM=Central Comercial Atual Pet <no-reply@mail.centralatualpet.com.br>
EMAIL_REPLY_TO=[[e-mail de suporte, opcional]]
SUPORTE_EMAIL_CONTATO=[[contato de suporte]]
PRIVACIDADE_EMAIL_CONTATO=[[canal de privacidade]]
```

Segredos: `RESEND_API_KEY=atualpet-resend-api-key:latest`, `MFA_ENCRYPTION_KEY=atualpet-mfa-encryption-key:latest` (via `--update-secrets` no script `privado/deploy/3-publicar-backend.sh`).

Antes da primeira publicação, crie os índices novos (somente criação, sem remover nada):

```bash
cd backend && CONFIRM_INDEX_CREATION=true INDEX_MODELS=Sessao,TokenSeguranca,ContadorUso,EmailEnvio,EventoSeguranca,DocumentoLegal,AceiteDocumento,Consentimento,SolicitacaoTitular npm run db:create-indexes
```

## 4.7 Teste de entrega

1. Publicar em homologação com `EMAIL_DESTINATARIOS_PERMITIDOS=@atualpet...` (domínio interno).
2. Usar "Esqueci minha senha" com uma conta de teste; conferir recebimento, remetente, SPF/DKIM "PASS" nos cabeçalhos e ausência de links reescritos.
3. Conferir **Privacidade e LGPD › E-mails** (contagem do dia e situação "Enviado").
4. Conferir o painel da Resend (Emails › Logs).

## 4.8 Consumo estimado

| Evento | E-mails |
|---|---|
| Recuperação de senha | 2 (link + confirmação) |
| Alteração de senha | 1 |
| Alteração de e-mail | 2 (3 em conta privilegiada) + 1 ao concluir |
| Verificação de e-mail / novo cadastro | 1 |
| Ativar/desativar 2FA | 1 |
| Solicitação LGPD pública | 2 (confirmação + protocolo) + atualizações |
| Comunicação de novos termos | 1 por usuário pendente (limitada à franquia não crítica do dia) |

Com ~100–300 usuários ativos, o uso diário típico fica abaixo de 20 e-mails. O gargalo é a **comunicação em massa** de novos termos: a Central envia no máximo 80/dia (reserva de 20%) e continua no dia seguinte sem duplicar. Se a base crescer, avaliar o plano Pro.
