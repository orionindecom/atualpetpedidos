import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Templates transacionais da Central Comercial Atual Pet.
// Cada template devolve { assunto, html, texto }. Todo valor dinâmico é
// escapado. Não há imagens remotas, pixels de rastreamento nem links
// reescritos: o rastreamento de abertura e de cliques fica desativado no
// domínio de envio (configuração da Resend, desligada por padrão).

const COR_PRIMARIA = "#2D8F8B";

// Logo enviado como imagem embutida (CID) em cada mensagem: aparece sem depender
// de imagem remota, não permite rastrear abertura e não precisa de hospedagem.
export const LOGO_CONTENT_ID = "logo-atualpet";
let logoCache = null;
export const anexosLayout = () => {
  if (!logoCache) {
    logoCache = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "email", "logo-atualpet-email.png"));
  }
  return [{ nome: "logo-atualpet.png", conteudo: logoCache, contentId: LOGO_CONTENT_ID, tipo: "image/png" }];
};
const COR_FUNDO = "#f5f7fa";
const COR_TEXTO = "#1f2a37";
const COR_SUAVE = "#5b6b7b";

export const escaparHtml = (valor) => String(valor ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

const formatarData = (data) => new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
}).format(data instanceof Date ? data : new Date(data));

const paragrafoHtml = (texto) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${COR_TEXTO};">${escaparHtml(texto)}</p>`;

const botaoHtml = (rotulo, url) => `
<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 24px;">
  <tr><td style="border-radius:10px;background:${COR_PRIMARIA};">
    <a href="${escaparHtml(url)}" target="_blank" rel="noopener noreferrer"
       style="display:inline-block;padding:14px 22px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">${escaparHtml(rotulo)}</a>
  </td></tr>
</table>
<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:${COR_SUAVE};">Se o botão não funcionar, copie e cole este endereço no navegador:<br><span style="word-break:break-all;color:${COR_TEXTO};">${escaparHtml(url)}</span></p>`;

const layout = ({ titulo, previa, blocosHtml, rodape }) => `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escaparHtml(titulo)}</title>
</head>
<body style="margin:0;padding:0;background:${COR_FUNDO};font-family:Arial,Helvetica,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escaparHtml(previa)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${COR_FUNDO};">
  <tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e3e8ee;">
      <tr><td style="background:#ffffff;padding:18px 28px 14px;border-bottom:4px solid #68C1BD;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
          <td style="vertical-align:middle;"><img src="cid:${LOGO_CONTENT_ID}" width="130" height="78" alt="Atual Pet" style="display:block;border:0;outline:none;width:130px;height:78px;"></td>
          <td style="vertical-align:middle;padding-left:14px;font-size:13px;font-weight:700;color:${COR_PRIMARIA};letter-spacing:.02em;">Central Comercial</td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:28px;">
        <h1 style="margin:0 0 18px;font-size:20px;line-height:1.3;color:${COR_TEXTO};">${escaparHtml(titulo)}</h1>
        ${blocosHtml}
      </td></tr>
      <tr><td style="padding:18px 28px;border-top:1px solid #eef1f4;font-size:12px;line-height:1.5;color:${COR_SUAVE};">
        ${escaparHtml(rodape)}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

const RODAPE_SEGURANCA = "Mensagem automática de segurança da Central Comercial Atual Pet. Não responda a este e-mail. A Atual Pet nunca solicita sua senha por e-mail, telefone ou mensagem.";
const RODAPE_PRIVACIDADE = "Mensagem automática do atendimento de privacidade da Central Comercial Atual Pet.";

// Monta HTML e texto a partir da mesma lista de blocos.
const montar = ({ assunto, titulo, previa, blocos, rodape = RODAPE_SEGURANCA }) => {
  const blocosHtml = blocos.map((bloco) => (bloco.botao ? botaoHtml(bloco.botao, bloco.url) : paragrafoHtml(bloco.texto))).join("\n");
  const texto = [
    titulo,
    "",
    ...blocos.map((bloco) => (bloco.botao ? `${bloco.botao}: ${bloco.url}` : bloco.texto)),
    "",
    "—",
    rodape,
  ].join("\n");
  return { assunto, html: layout({ titulo, previa: previa || titulo, blocosHtml, rodape }), texto };
};

const naoFoiVoce = (contato) => ({
  texto: contato
    ? `Se você não reconhece esta ação, altere sua senha imediatamente e fale com o suporte em ${contato}.`
    : "Se você não reconhece esta ação, altere sua senha imediatamente e fale com a equipe da Atual Pet.",
});

export const TEMPLATES = {
  reset_senha: ({ nome, url, minutos }) => montar({
    assunto: "Redefinição de senha — Central Atual Pet",
    titulo: "Redefinir sua senha",
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Recebemos um pedido para redefinir a senha da sua conta na Central Comercial Atual Pet.` },
      { botao: "Criar nova senha", url },
      { texto: `O link vale por ${minutos} minutos e só pode ser usado uma vez.` },
      { texto: "Se você não pediu a redefinição, ignore esta mensagem: sua senha atual continua válida." },
    ],
  }),

  senha_redefinida: ({ nome, em, contato }) => montar({
    assunto: "Sua senha foi redefinida — Central Atual Pet",
    titulo: "Senha redefinida",
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. A senha da sua conta foi redefinida em ${formatarData(em)} (horário de Brasília).` },
      { texto: "Por segurança, todas as sessões abertas foram encerradas. Entre novamente com a nova senha." },
      naoFoiVoce(contato),
    ],
  }),

  senha_alterada: ({ nome, em, contato }) => montar({
    assunto: "Sua senha foi alterada — Central Atual Pet",
    titulo: "Senha alterada",
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. A senha da sua conta foi alterada em ${formatarData(em)} (horário de Brasília).` },
      { texto: "As demais sessões abertas foram encerradas." },
      naoFoiVoce(contato),
    ],
  }),

  verificacao_email: ({ nome, url, horas }) => montar({
    assunto: "Confirme seu e-mail — Central Atual Pet",
    titulo: "Confirme seu endereço de e-mail",
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Confirme que este endereço pertence a você para proteger o acesso à sua conta.` },
      { botao: "Confirmar e-mail", url },
      { texto: `O link vale por ${horas} horas.` },
      { texto: "Se você não reconhece esta conta, ignore esta mensagem." },
    ],
  }),

  confirmacao_novo_email: ({ nome, url, horas }) => montar({
    assunto: "Confirme seu novo e-mail — Central Atual Pet",
    titulo: "Confirme o novo endereço de e-mail",
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Foi solicitada a alteração do e-mail de acesso da sua conta para este endereço.` },
      { botao: "Confirmar novo e-mail", url },
      { texto: `O link vale por ${horas} horas. A alteração só é concluída após todas as confirmações exigidas.` },
      { texto: "Se você não pediu essa alteração, ignore esta mensagem." },
    ],
  }),

  aviso_alteracao_email: ({ nome, novoEmailMascarado, urlCancelamento, contato }) => montar({
    assunto: "Pedido de alteração do e-mail da sua conta — Central Atual Pet",
    titulo: "Pedido de alteração de e-mail",
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Recebemos um pedido para trocar o e-mail de acesso da sua conta para ${novoEmailMascarado}.` },
      { texto: "Se foi você, nenhuma ação é necessária neste endereço." },
      { texto: "Se não foi você, cancele o pedido agora:" },
      { botao: "Cancelar a alteração", url: urlCancelamento },
      naoFoiVoce(contato),
    ],
  }),

  confirmacao_email_antigo: ({ nome, novoEmailMascarado, url, urlCancelamento, horas }) => montar({
    assunto: "Autorize a alteração do e-mail da sua conta — Central Atual Pet",
    titulo: "Autorize a alteração de e-mail",
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Sua conta possui acesso privilegiado. Para trocar o e-mail de acesso para ${novoEmailMascarado}, autorize a alteração também por este endereço.` },
      { botao: "Autorizar alteração", url },
      { texto: `O link vale por ${horas} horas.` },
      { texto: "Se não foi você, cancele o pedido:" },
      { botao: "Cancelar a alteração", url: urlCancelamento },
    ],
  }),

  email_alterado: ({ nome, novoEmailMascarado, em, contato }) => montar({
    assunto: "O e-mail da sua conta foi alterado — Central Atual Pet",
    titulo: "E-mail de acesso alterado",
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. O e-mail de acesso da sua conta foi alterado para ${novoEmailMascarado} em ${formatarData(em)} (horário de Brasília).` },
      { texto: "Este endereço não receberá mais as mensagens da conta." },
      naoFoiVoce(contato),
    ],
  }),

  alerta_seguranca: ({ nome, descricao, em, contato }) => montar({
    assunto: "Alerta de segurança da sua conta — Central Atual Pet",
    titulo: "Alerta de segurança",
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. ${descricao}` },
      { texto: `Data: ${formatarData(em)} (horário de Brasília).` },
      naoFoiVoce(contato),
    ],
  }),

  confirmacao_solicitacao_lgpd: ({ nome, url, horas }) => montar({
    assunto: "Confirme sua solicitação de privacidade — Atual Pet",
    titulo: "Confirme sua solicitação",
    rodape: RODAPE_PRIVACIDADE,
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Recebemos uma solicitação relacionada aos seus dados pessoais.` },
      { texto: "Para protegermos seus dados, confirme que este e-mail pertence a você. O prazo de atendimento começa após a confirmação." },
      { botao: "Confirmar solicitação", url },
      { texto: `O link vale por ${horas} horas. Se você não fez essa solicitação, ignore esta mensagem.` },
    ],
  }),

  lgpd_solicitacao_aberta: ({ nome, protocolo, categoria, prazo }) => montar({
    assunto: `Solicitação de privacidade ${protocolo} registrada — Atual Pet`,
    titulo: "Solicitação registrada",
    rodape: RODAPE_PRIVACIDADE,
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Sua solicitação foi registrada.` },
      { texto: `Protocolo: ${protocolo}` },
      { texto: `Tipo: ${categoria}` },
      ...(prazo ? [{ texto: `Previsão de resposta: até ${formatarData(prazo)} (horário de Brasília).` }] : []),
      { texto: "Guarde o número do protocolo. Você será avisado por e-mail sobre as atualizações." },
    ],
  }),

  lgpd_solicitacao_atualizada: ({ nome, protocolo, status, resposta }) => montar({
    assunto: `Atualização da solicitação ${protocolo} — Atual Pet`,
    titulo: "Sua solicitação foi atualizada",
    rodape: RODAPE_PRIVACIDADE,
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Há uma atualização na solicitação ${protocolo}.` },
      { texto: `Situação atual: ${status}` },
      ...(resposta ? [{ texto: `Resposta: ${resposta}` }] : []),
      { texto: "Se você possui conta na Central, acompanhe também em Minha conta › Privacidade." },
    ],
  }),

  encerramento_conta_solicitado: ({ nome, protocolo }) => montar({
    assunto: `Pedido de encerramento de conta ${protocolo} — Central Atual Pet`,
    titulo: "Pedido de encerramento recebido",
    rodape: RODAPE_PRIVACIDADE,
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Recebemos seu pedido de encerramento de conta (protocolo ${protocolo}).` },
      { texto: "O pedido passa por análise, pois a Central envolve pedidos, faturamento e obrigações comerciais. Você será avisado sobre a conclusão." },
      { texto: "Enquanto o pedido estiver em análise, você pode cancelá-lo em Minha conta › Encerramento de conta." },
    ],
  }),

  conta_encerrada: ({ nome, protocolo, em }) => montar({
    assunto: "Sua conta foi encerrada — Central Atual Pet",
    titulo: "Conta encerrada",
    rodape: RODAPE_PRIVACIDADE,
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Seu pedido de encerramento (protocolo ${protocolo}) foi concluído em ${formatarData(em)} (horário de Brasília).` },
      { texto: "O acesso foi desativado e os dados pessoais elegíveis foram eliminados ou anonimizados." },
      { texto: "Registros que a lei ou contratos exigem manter (por exemplo, pedidos e informações fiscais) são conservados com acesso restrito pelo prazo aplicável, conforme a Política de Privacidade." },
    ],
  }),

  termos_atualizados: ({ nome, documentos, url }) => montar({
    assunto: "Atualização dos Termos e da Política de Privacidade — Central Atual Pet",
    titulo: "Atualizamos nossos documentos",
    rodape: "Comunicação de serviço da Central Comercial Atual Pet. Não é uma mensagem publicitária.",
    blocos: [
      { texto: `Olá${nome ? `, ${nome}` : ""}. Atualizamos os seguintes documentos da Central Comercial: ${documentos}.` },
      { texto: "No próximo acesso, você poderá ler as novas versões e registrar sua concordância." },
      { botao: "Ler os documentos", url },
    ],
  }),
};

// Prioridade: e-mails críticos têm reserva própria na franquia diária/mensal.
export const PRIORIDADE_TEMPLATE = {
  reset_senha: "critica",
  senha_redefinida: "critica",
  senha_alterada: "critica",
  verificacao_email: "critica",
  confirmacao_novo_email: "critica",
  aviso_alteracao_email: "critica",
  confirmacao_email_antigo: "critica",
  email_alterado: "critica",
  alerta_seguranca: "critica",
  confirmacao_solicitacao_lgpd: "critica",
  lgpd_solicitacao_aberta: "critica",
  lgpd_solicitacao_atualizada: "critica",
  encerramento_conta_solicitado: "critica",
  conta_encerrada: "critica",
  termos_atualizados: "normal",
};

export const renderizarTemplate = (tipo, dados) => {
  if (!Object.hasOwn(TEMPLATES, tipo)) throw new Error(`Template de e-mail desconhecido: ${tipo}`);
  const template = TEMPLATES[tipo];
  return template(dados || {});
};
