# 7. Política interna de segurança da informação (minuta)

> Documento interno para aprovação da direção. Itens entre `[[ ]]` dependem de decisão da empresa.

## 7.1 Objetivo e escopo

Proteger a confidencialidade, integridade e disponibilidade das informações da Central Comercial Atual Pet e dos dados pessoais de clientes, parceiros, participantes de campanhas e colaboradores.

## 7.2 Papéis

| Papel | Responsável |
|---|---|
| Responsável pela segurança da Central | [[definir]] |
| Encarregado (DPO) | [[definir]] |
| Administradores da Central | usuários com perfil `admin` (mínimo necessário) |
| Gestão de privacidade | usuários com permissão `privacidade` |

## 7.3 Controle de acesso

- Acesso por perfil e permissões mínimas; revisão trimestral de usuários e permissões (Usuários e permissões).
- 2FA obrigatório para administradores após o período de adoção (`MFA_OBRIGATORIO_PERFIS=admin`), recomendado para Comercial.
- Contas pessoais e intransferíveis; a conta compartilhada da Logística usa identificação individual por PIN.
- Desligamento de colaborador: desativar no mesmo dia (revoga sessões).

## 7.4 Senhas e credenciais

- Mínimo de 10 caracteres, sem regras arbitrárias de composição, sem troca periódica forçada; bloqueio de senhas comuns.
- Segredos somente no Secret Manager (nunca em `.env` versionado, chat, e-mail ou documentação).
- Rotação de segredos: imediatamente em caso de suspeita; [[periodicidade]] nos demais casos.
- Chaves de API com o menor privilégio (ex.: Resend "Sending access").

## 7.5 Desenvolvimento seguro

- Revisão de código antes de publicar; testes automatizados obrigatórios (`npm test` em backend e frontend).
- Dependências: `npm audit` a cada publicação; correções críticas em até 7 dias.
- Testes nunca usam dados reais nem o banco de produção (usar `mongodb-memory-server` / `npm run homolog:natal`).
- Varredura de segredos ([[ferramenta: Gitleaks]]) antes de cada push.

## 7.6 Registros e monitoramento

- Eventos de segurança e ações administrativas registrados em `eventos_seguranca` (imutáveis, ~13 meses).
- Alertas de franquia de e-mail no painel; [[definir alerta externo]] para falhas recorrentes.
- Nunca registrar senhas, tokens, códigos 2FA ou conteúdo de e-mails em logs.

## 7.7 Backup e continuidade

- Backups do MongoDB Atlas: [[política/retenção]]; teste de restauração [[periodicidade]].
- Rollback de versões conforme documento 11.

## 7.8 Incidentes

Seguir o Plano de Resposta a Incidentes (documento 8).

## 7.9 Conscientização

Orientação anual da equipe sobre phishing, senhas e tratamento de dados pessoais.
