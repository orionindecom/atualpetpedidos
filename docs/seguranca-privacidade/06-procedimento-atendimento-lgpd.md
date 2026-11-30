# 6. Procedimento de atendimento LGPD e fluxos administrativos

## 6.1 Entradas

| Canal | Identificação | Início do prazo |
|---|---|---|
| Minha conta › Privacidade | sessão autenticada + e-mail da conta | imediato |
| Página pública `/privacidade` | confirmação por link enviado ao e-mail | após a confirmação |
| E-mail do canal ([[definir]]) | manual: o atendente abre o protocolo pela página pública em nome do titular, que confirma pelo e-mail | após a confirmação |

Download imediato dos próprios dados: Minha conta › Privacidade › Baixar meus dados (JSON, sem dados de terceiros nem credenciais).

## 6.2 Prazos

| Categoria | Prazo | Tipo |
|---|---|---|
| Confirmação de existência / acesso completo | 15 dias (art. 19, II) | legal |
| Demais (correção, eliminação, portabilidade, oposição etc.) | 15 dias (`LGPD_PRAZO_INTERNO_DIAS`) | **interno** — não há prazo regulamentar geral; ajustar com o jurídico |

O painel ordena por prazo e destaca vencidas.

## 6.3 Atendimento no painel (Privacidade e LGPD › Solicitações)

1. Abrir a solicitação; conferir identificação e descrição.
2. Mudar para **Em análise** e, se necessário, definir responsável (usuário com permissão `privacidade`).
3. Se faltar informação: **Aguardando titular** + mensagem visível (notificar por e-mail).
4. Executar a ação fora do painel quando necessário (ex.: correção cadastral em Clientes/Usuários).
5. Concluir ou indeferir **com resposta**. A resposta final vai por e-mail; não inclua dados sensíveis nem anexos.
6. O histórico é imutável e registra autor, data e situação.

Indeferimento: sempre fundamentado (ex.: obrigação legal de guarda, dado de terceiro, segredo comercial).

## 6.4 Encerramento de conta (fluxo administrativo)

1. Titular pede em Minha conta › Encerramento (senha + 2FA + frase de confirmação). Status: **Em análise**.
2. Admin abre a solicitação e lê a **Análise do encerramento**: pedidos em andamento, carteira de clientes, último administrador, cadastros no Natal, o que será conservado.
3. Resolver bloqueios (concluir/cancelar pedidos, reatribuir carteira).
4. Executar com senha (+2FA) e a frase **ENCERRAR CONTA**. Não é possível executar o próprio encerramento.
5. Efeitos: acesso bloqueado, sessões e links revogados, 2FA removido, nome/e-mail/telefones/redes anonimizados, CPF removido se não houver pedidos; pedidos, aceites, eventos e participações em campanha conservados.
6. O titular recebe confirmação no e-mail original; a solicitação fica concluída.

**Diferenças:** *desativar usuário* (Usuários › ativo = não) apenas bloqueia o acesso e é reversível; *encerrar conta* anonimiza e é irreversível; *encerrar relação comercial* é contratual e fora do sistema.

## 6.5 Recuperação de conta sem acesso ao e-mail

1. Titular contata o suporte. Confirmar identidade fora do sistema (ex.: contato do responsável no contrato, vídeo-chamada, dados do pedido) e registrar como foi confirmada.
2. Admin altera o e-mail em **Usuários** (o sistema remove a verificação, avisa o e-mail anterior, revoga sessões e registra evento administrativo).
3. O titular usa **Esqueci minha senha** no novo e-mail (o admin não define senha de terceiros, salvo exceção registrada).
4. Se o titular perdeu também o autenticador e os códigos: Privacidade e LGPD › API `POST /usuarios/:id/2fa/redefinir` (exige permissões `privacidade` + `usuarios`, senha do admin e motivo com a forma de confirmação de identidade). Um admin não pode redefinir o próprio 2FA.

## 6.6 Publicação de nova versão de documento legal

1. Privacidade e LGPD › Documentos › Nova versão (a partir da minuta ou da vigente).
2. Editar o rascunho; preencher todas as marcações `[[PENDENTE: ...]]` (a publicação é bloqueada enquanto existirem).
3. Validação jurídica do texto final.
4. Publicar: vigência (imediata ou futura, até 180 dias), "Exigir novo aceite" conforme a relevância da mudança, senha (+2FA) e a palavra **PUBLICAR**. O sistema grava hash SHA-256 e torna a versão imutável.
5. (Opcional) **Comunicar atualização**: envia e-mail aos pendentes, limitado à franquia do dia; repetir nos dias seguintes.
6. Primeira ativação do bloqueio: Configuração › Exigir aceite + perfis. Recomenda-se ativar após a comunicação e com prazo de antecedência.

Não existe forma de criar, alterar ou excluir aceites pelo painel.
