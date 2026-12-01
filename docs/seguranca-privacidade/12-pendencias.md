# 12. Pendências e informações necessárias

## 12.1 Informações da empresa para finalizar os documentos legais

Enquanto houver marcações `[[PENDENTE: ...]]`, o sistema **bloqueia a publicação** dos documentos e, por consequência, o aceite obrigatório.

| # | Informação | Onde é usada |
|---|---|---|
| 1 | Razão social completa | Termos, Política, Aviso do Natal |
| 2 | CNPJ | Termos, Política, Aviso do Natal |
| 3 | Endereço completo da sede | Termos, Política |
| 4 | Encarregado de dados (DPO): nome da pessoa ou empresa contratada | Política |
| 5 | E-mail do canal de privacidade (ex.: privacidade@...) | Política, Cookies, Aviso do Natal, página `/privacidade` (`PRIVACIDADE_EMAIL_CONTATO`) |
| 6 | Canal de suporte (e-mail e/ou telefone) | Termos (`SUPORTE_EMAIL_CONTATO` nos e-mails de segurança) |
| 7 | Comarca do foro | Termos |
| 8 | Cláusula de limitação de responsabilidade (redação do jurídico) | Termos |
| 9 | Região do cluster do MongoDB Atlas | Política (transferência internacional) |
| 10 | Confirmação dos contratos/DPA e do mecanismo de transferência internacional com Google, MongoDB, Vercel, Cloudinary e Resend | Política |
| 11 | Validação das bases legais e do teste de legítimo interesse (segurança e e-mails) | Política |
| 12 | Prazos de retenção: pedidos/fiscal, aceites, solicitações de titulares, consentimentos, cadastros reprovados/abandonados, campanha | Política e aba Retenção do painel |
| 13 | Natal Premiado 2026: papel do distribuidor (operador ou controlador conjunto) | Aviso do Natal |
| 14 | Regulamento vigente da campanha (link ou documento) | Aviso do Natal |
| 15 | Se a declaração do formulário do Natal ("autorizo o uso destes dados") deve virar texto de ciência — sem mudar regras | Formulário do Natal |
| 16 | Necessidade de autorização da promoção com sorteio (Lei 5.768/1971), se aplicável | Jurídico da campanha |
| 17 | Responsáveis pela segurança da informação e pela resposta a incidentes | Documentos 7 e 8 |

## 12.2 Decisões e ações suas (fora do código)

- [ ] Autorizar e executar a rotação do Mongo (usuário de privilégio mínimo) e a revogação de `atualpet_admin` — documento 13.
- [ ] Decidir sobre a limpeza do histórico público do GitHub ou tornar o repositório privado — documento 13.
- [ ] Ativar *Secret scanning* e *Push protection* no GitHub.
- [ ] Conferir as configurações de prévia da Vercel — documento 15.
- [ ] DMARC: acrescentar `rua=mailto:...` ao `_dmarc.centralatualpet.com.br` (hoje `p=none` sem relatórios); depois de algumas semanas, avaliar `p=quarantine`.
- [ ] Autorizar a publicação (backend no Cloud Run sem tráfego → validação → promoção; depois merge na `main`).

## 12.3 Técnicas (próximas etapas)

- [ ] Migração do token para cookie `HttpOnly` com CSRF — documento 14 (projeto separado).
- [ ] CSP do frontend em `Report-Only` e depois efetiva.
- [ ] Hospedar as fontes localmente (sem Google Fonts).
- [ ] Remover a pasta estática `/uploads` legada, se não for mais usada.
- [ ] Atualizar o `nodemon` (dependência de desenvolvimento, versão maior).
- [ ] Testes E2E automatizados de navegador (Playwright) para os fluxos novos.
- [ ] Procedimento manual para apagar comprovantes do Natal no Cloudinary após o prazo da campanha.

## 12.4 Concluídas nesta etapa

- [x] Resend: domínio verificado, chave no Secret Manager (versão 2, formato validado), envio real de todos os modelos e do fluxo completo de recuperação de senha.
- [x] `atualpet-mfa-encryption-key` criada (32 bytes) com acesso só da conta de execução do Cloud Run.
- [x] Política de senha de 15 caracteres, sem truncamento.
- [x] Interface de recuperação administrativa do 2FA.
- [x] Infraestrutura de retenção e descarte (simulação, bloqueios, execução protegida).
- [x] Gitleaks, OpenGrep e OWASP ZAP executados (documento 9).
