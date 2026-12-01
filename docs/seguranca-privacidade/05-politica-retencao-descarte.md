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

## Infraestrutura implementada (aba Retenção do painel)

- Categorias com prazo definido pela empresa: cadastros reprovados, cadastros pendentes abandonados, solicitações encerradas, consentimentos de contas encerradas, contatos copiados em pedidos de contas encerradas e participantes do Natal 2026 (contados a partir do sorteio).
- **Nenhum prazo vem preenchido.** Sem prazo, nada é elegível.
- Simulação (dry-run) sempre disponível; execução real exige prazo, marcação de validação jurídica, `RETENCAO_EXECUCAO_HABILITADA=true`, reautenticação e "DESCARTAR".
- Bloqueio por registro (processo, auditoria, pedido do titular).
- Auditoria em `eventos_seguranca` (só contagens, sem dados pessoais).

## Risco de reidentificação após anonimização

- **CNPJ e razão social conservados** identificam diretamente empresários individuais e MEIs (o nome pode estar na razão social). Tratar como dado pessoal nesses casos.
- **Cupons, valores e datas do Natal** + CNPJ do pet shop permitem reidentificar o responsável cruzando com fontes externas.
- **Identificadores internos** (`_id`, protocolo) ligam registros anonimizados a pedidos e eventos conservados: são pseudônimos, não anonimização plena (LGPD, art. 13, §4º).
- **Textos livres** (observações, descrições) podem conter nomes; a rotina substitui descrição e resposta das solicitações, mas observações em pedidos não são alteradas.
- **Backups** mantêm a versão anterior até expirarem.

## Procedimento de descarte

1. Identificar a categoria vencida (relatório administrativo — a criar).
2. Validar ausência de obrigação legal ou processo em curso.
3. Executar anonimização (preferencial) ou eliminação, com registro em `eventos_seguranca` (categoria `admin`).
4. Backups: o dado expira junto com o ciclo de retenção do backup; não restaurar dados eliminados sem nova base legal.
