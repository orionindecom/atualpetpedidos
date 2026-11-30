# 2. Inventário de dados pessoais e atividades de tratamento

> Bases legais e papéis abaixo são **propostas técnicas** para validação jurídica.

## 2.1 Inventário (onde cada dado está)

| Coleção / local | Titulares | Dados pessoais | Observações |
|---|---|---|---|
| `usuarios` | distribuidores, groomers, equipe interna | nome, e-mail, telefone, WhatsApp, CPF/CNPJ (`cnpj`), razão social, nome fantasia, cidade, UF, nome profissional, Instagram, TikTok, observação do cadastro, hash de senha, 2FA (segredo cifrado, hashes dos códigos), datas de acesso, aceites resumidos, histórico administrativo | CNPJ de PJ não é dado pessoal; CPF de groomer é |
| `pedidos` | representantes dos distribuidores, equipe | razão social, CNPJ, e-mail, telefone e WhatsApp do cliente (cópia no pedido), autores das ações (nome, perfil) | obrigação fiscal/contratual |
| `operadorlogisticas` | operadores da logística | nome, hash do PIN | — |
| `progressotreinamentos` | usuários | progresso por treinamento | — |
| `natalparticipacoes` e coleções `natal*` | responsáveis por pet shops, vendedores dos distribuidores | nome fantasia, razão social, CPF/CNPJ, responsável, WhatsApp, Instagram, data e valor da compra, comprovante (Cloudinary), nome do vendedor, hash do IP, user agent resumido (200 caracteres) | campanha em andamento |
| `sessoes` (novo) | usuários | navegador, sistema, tipo de dispositivo, IP, datas | TTL: expiração + 30 dias |
| `tokens_seguranca` (novo) | usuários, solicitantes | hash do token, e-mail novo/anterior em alteração | TTL: expiração + 7 dias |
| `eventos_seguranca` (novo) | usuários | tipo de evento, IP, dispositivo, data | TTL ~13 meses (Marco Civil: mín. 6 meses) |
| `emails_envios` (novo) | destinatários | hash e versão mascarada do e-mail, tipo, situação | TTL 180 dias; sem conteúdo nem links |
| `aceites_documentos` (novo) | usuários | documento, versão, hash, data, IP, dispositivo, sessão | imutável |
| `consentimentos` (novo) | usuários | finalidade, escolha, data | histórico imutável |
| `solicitacoes_titulares` (novo) | titulares com ou sem conta | nome, e-mail, relação, descrição, histórico | solicitação pública não confirmada expira |
| Navegador (Local Storage) | usuários | token, perfil, preferências | ver Política de Cookies |
| Cloudinary | participantes do Natal | imagens de comprovantes | pasta `atualpet/natal-2026/...` |
| Resend (novo) | destinatários | e-mail, nome, conteúdo da mensagem | retenção da Resend: 30 dias no plano gratuito |
| Logs do Cloud Run | todos | IP, caminho, user agent (logs padrão da plataforma) | a aplicação não registra tokens nem senhas |

## 2.2 Atividades de tratamento e papéis

| # | Atividade | Controlador | Operadores | Base legal proposta |
|---|---|---|---|---|
| T1 | Cadastro e aprovação de distribuidores/groomers | Atual Pet | Google Cloud, MongoDB, Vercel, Resend | art. 7º, V (procedimentos preliminares/contrato) |
| T2 | Pedidos, faturamento, logística | Atual Pet | Google Cloud, MongoDB | art. 7º, V e II (fiscal) |
| T3 | Gestão de acesso da equipe interna e operadores | Atual Pet (empregador) | Google Cloud, MongoDB | art. 7º, V (contrato de trabalho) e IX |
| T4 | Segurança da conta (sessões, 2FA, eventos, limites) | Atual Pet | Google Cloud, MongoDB | art. 7º, IX (legítimo interesse — elaborar LIA) |
| T5 | Registros de acesso à aplicação | Atual Pet | Google Cloud, MongoDB | art. 7º, II (Marco Civil, art. 15) |
| T6 | E-mails transacionais | Atual Pet | Resend | art. 7º, V e IX |
| T7 | Aceites, ciências, solicitações de titulares | Atual Pet | Google Cloud, MongoDB, Resend | art. 7º, II e VI |
| T8 | Treinamentos e materiais | Atual Pet | Google Cloud, MongoDB, Cloudinary | art. 7º, V |
| T9 | Player do YouTube (opcional) | Google (controlador próprio) após consentimento; Atual Pet decide incorporar | — | art. 7º, I (consentimento) |
| T10 | Natal Premiado 2026 | Atual Pet; papel do distribuidor **a definir** (operador ou controlador conjunto) | Google Cloud, MongoDB, Vercel, Cloudinary | art. 7º, V (regulamento), IX (antifraude), II |

## 2.3 Transferência internacional

| Fornecedor | Provável local | Mecanismo a confirmar |
|---|---|---|
| Google Cloud Run / Secret Manager | Brasil (`southamerica-east1`); suporte global | cláusulas contratuais / Resolução CD/ANPD nº 19/2024 |
| MongoDB Atlas | **região do cluster a confirmar** | idem |
| Vercel | EUA / rede global | idem |
| Cloudinary | EUA | idem |
| Resend | EUA | idem |
| Google (YouTube, Fonts) | EUA | idem; YouTube só após consentimento |

## 2.4 Dados sensíveis e crianças

Não há tratamento de dados sensíveis nem de crianças/adolescentes identificado.

## 2.5 Minimização aplicada nesta entrega

- Agente do usuário reduzido a "navegador · sistema" (sem string completa).
- E-mails registrados apenas como hash e máscara nos logs de envio.
- Tokens: apenas hash SHA-256 no banco; link com fragmento `#token=` (não vai a logs de servidor nem a `Referer`).
- Exportação do titular gerada na hora, sem arquivo armazenado.
