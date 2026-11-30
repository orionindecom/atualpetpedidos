# Política de Privacidade da Central Comercial Atual Pet

> **Minuta para validação jurídica.** Bases legais e prazos de retenção abaixo são **propostas técnicas** e precisam ser confirmados pelo jurídico. Os trechos `[[PENDENTE: ...]]` impedem a publicação até serem preenchidos.

## 1. Controlador e Encarregado

- **Controlador:** [[PENDENTE: RAZÃO SOCIAL]], CNPJ [[PENDENTE: CNPJ]], [[PENDENTE: ENDEREÇO COMPLETO]] ("Atual Pet").
- **Encarregado pelo tratamento de dados pessoais (DPO):** [[PENDENTE: NOME DO ENCARREGADO OU DA EMPRESA CONTRATADA]].
- **Canal de privacidade:** [[PENDENTE: E-MAIL DO CANAL DE PRIVACIDADE]] e a página https://centralatualpet.com.br/privacidade.

## 2. A quem esta Política se aplica

Esta Política vale para:

- representantes de distribuidores (clientes pessoa jurídica) e groomers cadastrados na Central;
- integrantes da equipe interna que usam a Central;
- operadores da logística identificados por PIN;
- pessoas cujos dados são informados na Central por terceiros, como responsáveis por pet shops cadastrados na campanha Natal Premiado Atual Pet 2026 (ver o Aviso de Privacidade da campanha);
- qualquer pessoa que use o canal público de privacidade.

## 3. Dados tratados

| Categoria | Dados | Origem |
|---|---|---|
| Cadastro e conta | nome do responsável, e-mail, telefone, WhatsApp, CPF ou CNPJ, razão social, nome fantasia, cidade, UF; para groomers também nome profissional, Instagram, TikTok e observações do cadastro | informados pelo titular ou pela empresa |
| Credenciais | senha (armazenada apenas como hash irreversível), segredo do aplicativo autenticador (cifrado) e códigos de recuperação (apenas hash) | gerados no cadastro e na configuração do 2FA |
| Comerciais | pedidos, itens, valores, tabelas de preço, histórico de aprovação, separação, conferência, faturamento, envio, entrega e retirada | uso da Central |
| Equipe interna e logística | nome, perfil, permissões, ações realizadas em pedidos; para operadores, nome e PIN (apenas hash) | administração da Atual Pet |
| Conteúdo | progresso em treinamentos e acessos a materiais | uso da Central |
| Segurança e acesso | endereço IP, data e hora de acesso, resumo do navegador e do sistema operacional, sessões ativas, eventos de segurança | registrados automaticamente |
| Privacidade | aceites e ciências de documentos (com versão, hash, data, IP e dispositivo), consentimentos opcionais, solicitações de titulares | uso da Central |
| E-mails transacionais | registro de envio (tipo, situação, data) com o destinatário apenas mascarado e em hash | uso da Central |
| Campanha Natal Premiado 2026 | ver Aviso de Privacidade da campanha | formulário da campanha |

A Central **não** trata dados pessoais sensíveis (art. 5º, II, da LGPD) e não se destina a crianças ou adolescentes.

## 4. Finalidades e bases legais (proposta para validação)

| Finalidade | Base legal proposta (LGPD, art. 7º) |
|---|---|
| Cadastrar, aprovar e manter a conta; permitir o acesso | execução de contrato e procedimentos preliminares (V) |
| Registrar e processar pedidos, faturamento e entregas | execução de contrato (V); cumprimento de obrigação legal ou regulatória, inclusive fiscal (II) |
| Garantir a segurança do acesso, prevenir fraudes e incidentes (2FA, sessões, limites de uso, alertas) | legítimo interesse (IX) — prevenção a fraudes e segurança do titular |
| Guardar registros de acesso à aplicação por 6 meses | cumprimento de obrigação legal (II) — Marco Civil da Internet, art. 15 |
| Registrar aceites, ciências e o atendimento de solicitações | cumprimento de obrigação legal (II) e exercício regular de direitos (VI) |
| Enviar e-mails transacionais (recuperação de senha, verificação, alertas) | execução de contrato (V) e legítimo interesse (IX) |
| Disponibilizar treinamentos e materiais | execução de contrato (V) |
| Carregar vídeos de treinamento hospedados no YouTube | consentimento (I), opcional e revogável |
| Operar a campanha Natal Premiado 2026 | ver Aviso de Privacidade da campanha |

[[PENDENTE: VALIDAÇÃO JURÍDICA DAS BASES LEGAIS E DO TESTE DE LEGÍTIMO INTERESSE (LIA) PARA SEGURANÇA E E-MAILS]]

## 5. Compartilhamento e fornecedores (operadores)

A Atual Pet não vende dados pessoais. Os dados são compartilhados somente com fornecedores que operam a Central em nome da Atual Pet:

| Fornecedor | Serviço | Dados envolvidos |
|---|---|---|
| Google Cloud (Google LLC) | hospedagem do servidor da Central (Cloud Run, região São Paulo) e cofre de segredos | todos os dados processados pela Central |
| MongoDB Atlas (MongoDB, Inc.) | banco de dados | todos os dados armazenados — região [[PENDENTE: REGIÃO DO CLUSTER ATLAS]] |
| Vercel Inc. | hospedagem da interface web | endereço IP e dados técnicos de acesso |
| Cloudinary Ltd. | armazenamento de imagens de produtos, materiais e comprovantes da campanha | imagens enviadas |
| Resend (Plus Five Five, Inc.) | envio de e-mails transacionais | nome, e-mail e conteúdo da mensagem |
| Google LLC (YouTube) | vídeos de treinamento, somente após consentimento | IP e cookies do YouTube |
| Google LLC (Google Fonts) | fontes tipográficas da interface | endereço IP |

[[PENDENTE: CONFIRMAR RAZÕES SOCIAIS, CONTRATOS (DPA) E SUBPROCESSADORES DE CADA FORNECEDOR]]

Também podemos compartilhar dados com autoridades públicas, quando exigido por lei ou ordem judicial, e com assessores jurídicos e contábeis, quando necessário.

## 6. Transferência internacional

Alguns fornecedores (Vercel, Cloudinary, Resend e Google) podem processar dados fora do Brasil, especialmente nos Estados Unidos. Essas transferências se apoiam nos mecanismos do art. 33 da LGPD, como as cláusulas-padrão contratuais aprovadas pela ANPD. [[PENDENTE: CONFIRMAR O MECANISMO ADOTADO COM CADA FORNECEDOR]]

## 7. Retenção (proposta para validação)

| Dados | Prazo proposto |
|---|---|
| Conta ativa | enquanto durar a relação comercial |
| Pedidos, faturamento e registros fiscais | [[PENDENTE: PRAZO FISCAL — referência usual de 5 anos a contar do exercício seguinte]] |
| Registros de acesso à aplicação (IP, data e hora) | mínimo de 6 meses (Marco Civil, art. 15); a Central descarta eventos de segurança após cerca de 13 meses |
| Sessões encerradas ou expiradas | 30 dias após a expiração |
| Links de recuperação e confirmação | 7 dias após a expiração |
| Registro de envio de e-mails | 180 dias |
| Aceites, ciências e solicitações de titulares | [[PENDENTE: PRAZO — sugestão: duração da relação + 5 anos]] |
| Solicitação pública não confirmada | descartada cerca de 9 dias após o envio |
| Campanha Natal Premiado 2026 | ver Aviso de Privacidade da campanha |

Ao fim dos prazos, os dados são eliminados ou anonimizados, salvo hipóteses do art. 16 da LGPD.

## 8. Segurança

Adotamos medidas técnicas e administrativas, entre elas: conexão cifrada (HTTPS), senhas com hash bcrypt, autenticação em dois fatores, sessões revogáveis, controle de acesso por perfil e permissão, isolamento de dados entre distribuidores, limites contra abuso, segredos em cofre de credenciais e registros de auditoria. Nenhum sistema é totalmente imune a incidentes; se ocorrer um incidente que possa gerar risco ou dano relevante, comunicaremos a ANPD e os titulares afetados nos termos da regulamentação.

## 9. Seus direitos (LGPD, art. 18)

Você pode solicitar: confirmação da existência de tratamento; acesso aos dados; correção de dados incompletos, inexatos ou desatualizados; anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade; portabilidade; eliminação de dados tratados com consentimento; informação sobre compartilhamento; informação sobre a possibilidade de não consentir e suas consequências; revogação do consentimento; oposição; e revisão de decisões automatizadas.

**Como exercer:**

- com conta: **Minha conta › Privacidade** (inclui o download imediato dos seus dados em formato estruturado);
- sem conta: https://centralatualpet.com.br/privacidade (é necessário confirmar o e-mail);
- e-mail: [[PENDENTE: E-MAIL DO CANAL DE PRIVACIDADE]].

A confirmação de existência e o acesso completo são respondidos em até 15 dias (art. 19, II). Demais pedidos são respondidos no menor prazo possível; alguns podem ser negados com justificativa, por exemplo quando houver obrigação legal de guarda. Você também pode apresentar reclamação à ANPD (https://www.gov.br/anpd).

## 10. Decisões automatizadas

A Central não toma decisões baseadas unicamente em tratamento automatizado que afetem seus interesses. A aprovação de cadastros e pedidos é feita por pessoas. Limites automáticos de segurança (por exemplo, bloqueio temporário após muitas tentativas de login) apenas protegem a conta e expiram sozinhos.

## 11. Cookies e armazenamento local

Ver a Política de Cookies.

## 12. Alterações

Esta Política pode ser atualizada. A versão vigente, as versões anteriores e a data de vigência ficam disponíveis na Central.
