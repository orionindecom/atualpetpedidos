# 5. Política interna de retenção e descarte (minuta)

> Prazos marcados como **proposta** dependem de validação jurídica/contábil. Retenção legal não justifica guardar tudo indefinidamente: cada categoria tem prazo e fundamento.

| Categoria | Prazo | Fundamento | Descarte | Implementado |
|---|---|---|---|---|
| Conta ativa | enquanto durar a relação | execução de contrato | — | — |
| Conta encerrada: identificação pessoal (nome, e-mail, telefones, redes, CPF sem pedidos) | eliminação/anonimização na execução do encerramento | art. 16 LGPD | anonimização imediata | **Sim** (`executarEncerramento`) |
| Pedidos, faturamento, logística | proposta: 5 anos após o exercício (validar com contabilidade) | obrigação fiscal; defesa em processos | rotina futura de anonimização | Não (pendente) |
| Registros de acesso (IP, data/hora) | ~13 meses (mín. legal 6 meses) | Marco Civil, art. 15 | TTL automático | **Sim** (`eventos_seguranca`, 400 dias) |
| Sessões | expiração + 30 dias | segurança | TTL | **Sim** |
| Tokens de e-mail (reset, verificação, LGPD) | expiração + 7 dias | segurança | TTL | **Sim** |
| Contadores de limite e franquia | até 35 dias | operação | TTL | **Sim** |
| Registro de envio de e-mails | 180 dias | monitoramento e prova de envio | TTL | **Sim** |
| Aceites e ciências | proposta: duração da relação + 5 anos | prova (art. 8º, §2º; exercício de direitos) | rotina futura | Não (pendente) |
| Consentimentos opcionais | proposta: duração da relação + 5 anos | prova | rotina futura | Não |
| Solicitações de titulares | proposta: 5 anos após encerramento | prestação de contas | rotina futura | Não |
| Solicitação pública não confirmada | ~9 dias | não houve identificação | TTL | **Sim** |
| Natal Premiado 2026 (cadastros, comprovantes, cupons) | proposta: fim do prazo de reclamações e prestação de contas da campanha | regulamento; obrigações da promoção | eliminação/anonimização planejada | Não (pendente, não alterar durante a campanha) |
| Backups (`backup-natal-2026/`, Atlas) | definir | continuidade | definir rotação | Não |
| Logs do Cloud Run | padrão da plataforma (verificar) | operação | configuração do GCP | Verificar |

Responsável pela revisão anual: [[definir]].

## Procedimento de descarte

1. Identificar a categoria vencida (relatório administrativo — a criar).
2. Validar ausência de obrigação legal ou processo em curso.
3. Executar anonimização (preferencial) ou eliminação, com registro em `eventos_seguranca` (categoria `admin`).
4. Backups: o dado expira junto com o ciclo de retenção do backup; não restaurar dados eliminados sem nova base legal.
