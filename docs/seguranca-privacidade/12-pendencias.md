# 12. Pendências

## 12.1 Jurídicas (para finalizar os documentos)

- [ ] Razão social, CNPJ, endereço e comarca do foro.
- [ ] Encarregado (DPO): nome ou empresa, e-mail do canal de privacidade.
- [ ] Canal de suporte (e-mail/telefone).
- [ ] Cláusula de limitação de responsabilidade dos Termos (considerando contratos com distribuidores).
- [ ] Validação das bases legais e elaboração do LIA (legítimo interesse) para segurança e e-mails.
- [ ] Prazos de retenção: fiscal/pedidos, aceites, solicitações, campanha.
- [ ] Contratos/DPA e mecanismo de transferência internacional com Google, MongoDB, Vercel, Cloudinary e Resend; região do cluster Atlas.
- [ ] **Natal Premiado 2026**: papel do distribuidor (operador × controlador conjunto); regulamento vigente (não existe no repositório); a declaração do formulário fala em "autorizo o uso destes dados" — avaliar troca por ciência, **sem** alterar regras; avaliar exigência de autorização da promoção comercial com sorteio (Lei 5.768/1971) se aplicável.
- [ ] Prazos de comunicação de incidentes conforme regulamento vigente da ANPD.

## 12.2 Administrativas / configuração externa

- [ ] Conta na Resend, domínio `mail.centralatualpet.com.br`, registros DNS (SPF, DKIM, MX de retorno, DMARC) e chave "Sending access" (documento 4).
- [ ] Segredos `atualpet-resend-api-key` e `atualpet-mfa-encryption-key` no Secret Manager + IAM da conta de execução.
- [ ] Confirmar no MongoDB Atlas que o usuário `atualpet_admin` do `.env` antigo (histórico Git) foi removido ou teve a senha trocada; decidir sobre reescrita do histórico do repositório (item C-1).
- [ ] Rotacionar credenciais Mongo/Cloudinary (pendência anterior de 19/11/2026).
- [ ] Autorizar a execução de Gitleaks e OWASP ZAP via Docker (download das imagens oficiais).

## 12.3 Operacionais / técnicas

- [ ] Publicar e ativar conforme documento 11.
- [ ] Interface para o admin redefinir 2FA de usuário (hoje somente via API `POST /api/admin/privacidade/usuarios/:id/2fa/redefinir`).
- [ ] CSP do frontend em modo Report-Only e depois efetivo.
- [ ] Hospedar fontes localmente (evitar Google Fonts).
- [ ] Migrar o token de acesso para cookie `HttpOnly` (proposta A-5).
- [ ] Rotinas de retenção para pedidos, aceites e campanha.
- [ ] Alinhar senha mínima do cadastro (8 → 10).
- [ ] Atualizar `nodemon` (versão maior, só desenvolvimento).
- [ ] Testes E2E de navegador (Playwright) para os fluxos novos.
- [ ] Avaliar remoção da pasta estática `/uploads` legada.
