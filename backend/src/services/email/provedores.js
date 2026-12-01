import { Resend } from "resend";

// Provedores de e-mail. O restante da aplicação usa só a interface
// { nome, enviar(mensagem) -> { id } }, o que permite trocar de provedor
// sem reescrever controllers ou serviços.

export class ErroProvedorEmail extends Error {
  constructor(codigo, { transitorio = false, cota = false, statusCode = null } = {}) {
    super(`Falha no provedor de e-mail: ${codigo}`);
    this.name = "ErroProvedorEmail";
    this.codigo = codigo;
    this.transitorio = transitorio;
    this.cota = cota;
    this.statusCode = statusCode;
  }
}

// Classificação conforme https://resend.com/docs/api-reference/errors
const ERROS_TRANSITORIOS = new Set([
  "rate_limit_exceeded",
  "concurrent_idempotent_requests",
  "resource_locked",
  "application_error",
  "internal_server_error",
  "dns_lookup_failed",
  "service_unavailable",
]);
const ERROS_COTA = new Set(["daily_quota_exceeded", "monthly_quota_exceeded"]);

export const classificarErroResend = (erro) => {
  const codigo = String(erro?.name || erro?.code || "erro_desconhecido").slice(0, 80);
  const status = Number(erro?.statusCode) || null;
  if (ERROS_COTA.has(codigo)) return new ErroProvedorEmail(codigo, { cota: true, statusCode: status });
  const transitorio = ERROS_TRANSITORIOS.has(codigo) || (status !== null && status >= 500);
  return new ErroProvedorEmail(codigo, { transitorio, statusCode: status });
};

export const criarProvedorResend = (apiKey) => {
  const cliente = new Resend(apiKey);
  return {
    nome: "resend",
    async enviar({ de, para, responderPara, assunto, html, texto, chaveIdempotencia, tags, anexos }) {
      let resposta;
      try {
        resposta = await cliente.emails.send(
          {
            from: de,
            to: [para],
            subject: assunto,
            html,
            text: texto,
            ...(responderPara ? { replyTo: responderPara } : {}),
            ...(tags?.length ? { tags } : {}),
            // Imagens embutidas (logo) referenciadas no HTML por cid:<contentId>.
            ...(anexos?.length ? { attachments: anexos.map((a) => ({ filename: a.nome, content: a.conteudo, contentId: a.contentId, contentType: a.tipo })) } : {}),
          },
          { idempotencyKey: chaveIdempotencia }
        );
      } catch {
        // Erros de rede/tempo esgotado do cliente HTTP: podem ser repetidos.
        throw new ErroProvedorEmail("falha_rede", { transitorio: true });
      }
      if (resposta?.error) throw classificarErroResend(resposta.error);
      return { id: resposta?.data?.id || null };
    },
  };
};

// Provedor em memória para testes e homologação local: nada sai da máquina.
export const criarProvedorMemoria = () => {
  const mensagens = [];
  let falhas = [];
  return {
    nome: "memoria",
    mensagens,
    // Fila de erros a lançar nas próximas chamadas (testes de falha/retentativa).
    simularFalhas(lista) { falhas = [...lista]; },
    async enviar(mensagem) {
      if (falhas.length > 0) throw falhas.shift();
      mensagens.push({ ...mensagem, enviadoEm: new Date() });
      return { id: `mem_${mensagens.length}` };
    },
    limpar() { mensagens.length = 0; falhas = []; },
  };
};
