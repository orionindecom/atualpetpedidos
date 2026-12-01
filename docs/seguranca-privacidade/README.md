# Segurança, Privacidade e LGPD — Central Comercial Atual Pet

Documentação da atualização da branch `feat/security-privacy-lgpd` (30/11 a 01/12/2026).

> **Importante:** este material não declara conformidade integral com a LGPD. As minutas legais, as bases legais e os prazos de retenção dependem de validação jurídica e operacional.

| # | Documento | Conteúdo |
|---|---|---|
| 1 | [01-diagnostico-inicial.md](01-diagnostico-inicial.md) | Diagnóstico, perfis, autenticação e plano |
| 2 | [02-inventario-e-tratamentos.md](02-inventario-e-tratamentos.md) | Inventário de dados, atividades de tratamento, papéis, matriz de bases legais, transferências |
| 3 | [03-arquitetura-api-modelos.md](03-arquitetura-api-modelos.md) | Arquitetura, rotas da API, entidades, variáveis e feature flags |
| 4 | [04-resend-dns-secret-manager.md](04-resend-dns-secret-manager.md) | Resend, DNS (SPF/DKIM/DMARC), Secret Manager, IAM, Cloud Run, consumo |
| 5 | [05-politica-retencao-descarte.md](05-politica-retencao-descarte.md) | Política interna de retenção e descarte |
| 6 | [06-procedimento-atendimento-lgpd.md](06-procedimento-atendimento-lgpd.md) | Atendimento aos titulares e fluxos administrativos |
| 7 | [07-politica-seguranca-informacao.md](07-politica-seguranca-informacao.md) | Política interna de segurança da informação |
| 8 | [08-plano-resposta-incidentes.md](08-plano-resposta-incidentes.md) | Plano de resposta a incidentes |
| 9 | [09-relatorio-seguranca.md](09-relatorio-seguranca.md) | Auditoria: achados por criticidade |
| 10 | [10-relatorio-testes.md](10-relatorio-testes.md) | Testes executados e cobertura |
| 11 | [11-homologacao-publicacao-rollback.md](11-homologacao-publicacao-rollback.md) | Checklist de homologação, publicação e rollback |
| 12 | [12-pendencias.md](12-pendencias.md) | **Informações da empresa necessárias** e pendências |
| 13 | [13-credenciais-historico-e-revogacao.md](13-credenciais-historico-e-revogacao.md) | Credenciais no histórico Git e procedimento de revogação |
| 14 | [14-adr-armazenamento-token.md](14-adr-armazenamento-token.md) | Decisão sobre JWT no localStorage × cookie HttpOnly |
| 15 | [15-revisao-preview-vercel.md](15-revisao-preview-vercel.md) | Segurança das prévias da Vercel |

Minutas dos documentos legais (importáveis pelo painel como rascunho):

- `backend/src/legal/minutas/termos_uso.md`
- `backend/src/legal/minutas/politica_privacidade.md`
- `backend/src/legal/minutas/politica_cookies.md`
- `backend/src/legal/minutas/aviso_privacidade_natal_2026.md`
