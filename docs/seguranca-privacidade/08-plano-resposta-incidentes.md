# 8. Plano de resposta a incidentes de segurança (minuta)

> Referência: Resolução CD/ANPD nº 15/2024 (Regulamento de Comunicação de Incidente de Segurança). Confirmar prazos vigentes com o jurídico.

## 8.1 Equipe

| Função | Pessoa | Contato |
|---|---|---|
| Coordenação | [[definir]] | [[ ]] |
| Técnico (Cloud Run, Atlas, Vercel) | [[definir]] | [[ ]] |
| Encarregado / jurídico | [[definir]] | [[ ]] |
| Comunicação | [[definir]] | [[ ]] |

## 8.2 Etapas

1. **Detecção e registro** (hora zero): quem detectou, o quê, quando. Abrir registro interno.
2. **Contenção imediata** (conforme o caso):
   - credencial vazada: rotacionar o segredo no Secret Manager e publicar nova revisão do Cloud Run;
   - conta comprometida: desativar o usuário (revoga sessões) ou usar "encerrar todas as sessões";
   - JWT_SECRET comprometido: trocar o segredo (invalida todos os tokens) e publicar;
   - abuso de e-mail: `EMAIL_ENABLED=false` e revogar a chave da Resend;
   - aceite obrigatório causando bloqueio indevido: `ACEITE_OBRIGATORIO_DESATIVADO=true`.
3. **Avaliação** (até 48 h): dados afetados, titulares, volume, risco ou dano relevante (dados sensíveis, financeiros, de autenticação, em larga escala?).
4. **Comunicação à ANPD e aos titulares**, se houver risco ou dano relevante: prazo regulamentar de **3 dias úteis** a partir do conhecimento, pelo formulário da ANPD, com as informações exigidas (natureza dos dados, titulares, medidas, riscos, contato do encarregado). Validar com o jurídico.
5. **Erradicação e recuperação**: corrigir a causa, restaurar serviços, monitorar.
6. **Lições aprendidas** (até 15 dias): relatório, ações corretivas, atualização deste plano.

## 8.3 Registro de incidentes

Manter registro de todos os incidentes, inclusive os não comunicados, por no mínimo 5 anos (conforme regulamento da ANPD), com: data, descrição, dados envolvidos, avaliação de risco, medidas e decisão sobre a comunicação.

## 8.4 Fontes de evidência na Central

- `eventos_seguranca` (logins, falhas, alterações de credenciais, ações administrativas);
- `sessoes` (dispositivos e IPs);
- `emails_envios` (envios, falhas, bloqueios de franquia);
- logs do Cloud Run e auditoria do GCP; logs de acesso do Atlas.

## 8.5 Achado já conhecido

O histórico do repositório GitHub contém um `backend/.env` de 16/06/2026 com `MONGO_URI` (usuário `atualpet_admin`) e `JWT_SECRET` antigos. Os valores diferem dos atuais locais, mas é preciso confirmar que o usuário antigo foi removido/rotacionado no Atlas (ver relatório de segurança, item C-1).
