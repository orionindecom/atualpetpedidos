# Política de Privacidade da Central Comercial Atual Pet

> Versão 1.0 — minuta para aprovação jurídica. Itens marcados com `[[PENDENTE: ...]]` dependem de confirmação da empresa e impedem a publicação até serem resolvidos.

## 1. Quem é responsável pelos seus dados

**Controlador:** ORION IND E COM DE COSMETICOS LTDA. (marca Atual Pet), CNPJ 41.994.699/0001-30, Rua Hawai, nº 77, Jardim Margarida, Vargem Grande Paulista/SP, CEP 06739-064, Brasil ("Orion").

**Canal de privacidade e atendimento ao titular:** administrativo@orionpet.com.br e a página https://centralatualpet.com.br/privacidade.

[[PENDENTE: situação do encarregado pelo tratamento de dados pessoais — a empresa ainda não designou encarregado. Confirmar se a Orion se enquadra como agente de tratamento de pequeno porte dispensado de indicação (Resolução CD/ANPD nº 2/2022) ou designar formalmente um encarregado (Resolução CD/ANPD nº 18/2024) e publicar sua identificação aqui.]]

## 2. A quem esta Política se aplica

- representantes de distribuidores (empresas clientes) e groomers cadastrados;
- integrantes da equipe da Orion que usam a Central (administração, comercial, vendedores, marketing e logística);
- operadores da logística identificados por PIN;
- pessoas que usam o canal público de privacidade;
- responsáveis por pet shops informados no formulário da campanha Natal Premiado Atual Pet 2026, que contam também com um aviso específico.

A Central é uma plataforma entre empresas, não se destina a consumidores finais e não trata dados pessoais sensíveis nem dados de crianças e adolescentes.

## 3. Dados tratados e como são coletados

| Categoria | Dados | Como coletamos |
|---|---|---|
| Cadastro | nome do responsável, e-mail, telefone, WhatsApp, CPF ou CNPJ, razão social, nome fantasia; para groomers, também nome profissional, cidade, UF, Instagram, TikTok e observações | informados por você no cadastro ou pela equipe da Orion |
| Credenciais | senha (guardada só como hash irreversível), segredo do aplicativo autenticador (cifrado) e códigos de recuperação (só hash) | criados por você |
| Pedidos | itens, quantidades, valores, tabela de preços, dados de contato da empresa copiados no pedido, histórico de aprovação, separação, conferência, faturamento, envio, entrega e retirada | uso da Central |
| Equipe e operadores | nome, perfil, permissões, ações realizadas; para operadores, nome e PIN (só hash) | cadastro feito pela Orion |
| Conteúdos | progresso em treinamentos | uso da Central |
| Segurança e acesso | endereço IP, data e hora de acesso, navegador e sistema operacional resumidos, sessões, eventos de segurança | registro automático |
| Privacidade | aceites e ciências de documentos (versão, hash, data, IP, dispositivo), escolhas de privacidade, solicitações de titulares | uso da Central |
| E-mails da Central | tipo da mensagem, situação do envio e endereço apenas mascarado | registro automático |

## 4. Para que usamos e com qual base legal

| Finalidade | Base legal (LGPD, art. 7º) |
|---|---|
| Analisar o cadastro, criar e manter a conta, permitir o acesso | procedimentos preliminares e execução de contrato (V) |
| Registrar e processar pedidos, faturamento e entregas | execução de contrato (V) e cumprimento de obrigação legal ou regulatória, inclusive fiscal (II) |
| Gerir acessos e permissões da equipe e dos operadores | execução de contrato (V) |
| Proteger contas e a Central: sessões, autenticação em dois fatores, limites contra abuso, alertas, eventos de segurança | legítimo interesse da Orion e dos usuários na segurança (IX), com medidas para limitar os dados ao necessário |
| Guardar registros de acesso à aplicação | cumprimento de obrigação legal (II) — Marco Civil da Internet, art. 15 |
| Enviar e-mails de serviço: recuperação de senha, confirmação de e-mail, alertas de segurança, respostas a solicitações | execução de contrato (V) e legítimo interesse (IX) |
| Registrar aceites, ciências e o atendimento aos titulares | cumprimento de obrigação legal (II) e exercício regular de direitos (VI) |
| Disponibilizar treinamentos e materiais | execução de contrato (V) |
| Carregar vídeos de treinamento do YouTube | consentimento (I), opcional e revogável a qualquer momento |
| Campanha Natal Premiado 2026 | ver o Aviso de Privacidade da campanha |

Não usamos seus dados para publicidade nem tomamos decisões exclusivamente automatizadas que afetem seus interesses. Bloqueios temporários de segurança (por exemplo, após várias tentativas de login) expiram sozinhos.

## 5. Recuperação de senha, verificação de e-mail e dois fatores

- **Recuperação de senha:** enviamos um link de uso único, válido por 30 minutos, ao e-mail cadastrado. Guardamos apenas um código derivado do link (hash). A resposta da tela é a mesma exista ou não a conta, para proteger a privacidade.
- **Verificação e alteração de e-mail:** a troca só vale após a confirmação pelo novo endereço (e, em contas com acesso privilegiado, também pelo endereço anterior). O endereço anterior é avisado.
- **Dois fatores (opcional):** o segredo do aplicativo autenticador é armazenado cifrado; os códigos de recuperação, apenas como hash. A remoção do 2FA pela administração exige confirmação de identidade e é registrada e avisada por e-mail.

## 6. Compartilhamento e prestadores de serviço

A Orion não vende dados pessoais. Compartilhamos dados apenas com prestadores que operam a Central em nome da Orion e somente na medida necessária:

| Prestador | Serviço | Local de processamento identificado |
|---|---|---|
| Google Cloud (Cloud Run, Secret Manager, Cloud Storage) | servidor da Central e cofre de segredos | região São Paulo (southamerica-east1) |
| MongoDB Atlas (MongoDB, Inc.) | banco de dados | AWS São Paulo (sa-east-1) |
| Vercel Inc. | hospedagem da interface | rede global da Vercel |
| Cloudinary | imagens de produtos, materiais e comprovantes da campanha | [[PENDENTE: confirmar região de armazenamento da conta Cloudinary]] |
| Resend | envio de e-mails da Central | [[PENDENTE: confirmar região de processamento da Resend]] |
| Google (YouTube) | vídeos de treinamento, somente com sua autorização | serviço do Google |
| Google Fonts | fontes da interface (recebe o endereço IP) | serviço do Google |

Também podemos compartilhar dados quando exigido por lei, por ordem judicial ou para exercício regular de direitos, e com assessores jurídicos e contábeis sob dever de sigilo.

## 7. Transferência internacional

O banco de dados e o servidor estão no Brasil. Alguns prestadores (Vercel, Resend, Cloudinary e Google) podem processar dados fora do Brasil. Essas transferências devem se apoiar nos mecanismos do art. 33 da LGPD. [[PENDENTE: confirmar o mecanismo aplicável com cada prestador (cláusulas-padrão contratuais da ANPD ou outro) após análise dos contratos e termos de tratamento de dados.]]

## 8. Por quanto tempo guardamos

| Dados | Prazo |
|---|---|
| Conta ativa | enquanto durar a relação comercial ou o vínculo |
| Pedidos e registros comerciais e fiscais | pelo prazo das obrigações fiscais e contratuais aplicáveis |
| Registros de acesso à aplicação | no mínimo 6 meses (Marco Civil da Internet, art. 15); a Central descarta eventos de segurança após cerca de 13 meses |
| Sessões | até 30 dias após a expiração |
| Links de recuperação e confirmação | até 7 dias após a expiração |
| Registro de envio de e-mails | 180 dias |
| Aceites e solicitações de titulares | pelo prazo necessário para comprovar o cumprimento da LGPD e exercer direitos |
| Campanha Natal Premiado 2026 | ver o Aviso de Privacidade da campanha |

Encerrado o prazo, os dados são eliminados ou anonimizados, salvo as hipóteses de conservação do art. 16 da LGPD.

## 9. Como protegemos

Conexão cifrada (HTTPS), senhas com hash, autenticação em dois fatores opcional, sessões revogáveis, controle de acesso por perfil, separação de dados entre clientes, limites contra abuso, segredos em cofre de credenciais e registros de auditoria. Nenhum sistema é totalmente imune a incidentes; se ocorrer um incidente que possa acarretar risco ou dano relevante, comunicaremos a ANPD e os titulares nos termos da regulamentação.

## 10. Seus direitos

Você pode pedir: confirmação de que tratamos seus dados; acesso; correção; anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade; portabilidade; eliminação de dados tratados com consentimento; informação sobre compartilhamento; informação sobre a possibilidade de não consentir; revogação do consentimento; oposição; e revisão de decisões automatizadas.

**Como pedir:**
- com conta: **Minha conta › Privacidade** — inclui a confirmação imediata em formato simplificado e o download dos seus dados;
- sem conta: https://centralatualpet.com.br/privacidade (confirmação pelo e-mail informado);
- e-mail: administrativo@orionpet.com.br.

A confirmação de existência e o acesso aos dados em formato simplificado são imediatos; a declaração completa é fornecida em até 15 dias (LGPD, art. 19). Os demais pedidos são respondidos no menor prazo possível. Alguns podem ser negados de forma fundamentada, por exemplo quando houver obrigação legal de guarda. Você também pode apresentar petição à ANPD (https://www.gov.br/anpd).

## 11. Encerramento da conta

Você pode pedir o encerramento em **Minha conta › Encerramento de conta**. Após a análise, o acesso é desativado, as sessões são encerradas e os dados pessoais elegíveis são eliminados ou anonimizados. Pedidos, registros fiscais, logísticos e de auditoria e participações válidas em campanhas são conservados pelo prazo necessário, com acesso restrito.

## 12. Cookies e armazenamento local

Ver a Política de Cookies.

## 13. Alterações

Esta Política pode ser atualizada. A versão vigente, as anteriores e as datas de vigência ficam disponíveis na Central.
