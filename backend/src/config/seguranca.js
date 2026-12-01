// Configuração central de segurança, privacidade e e-mails transacionais.
// Lida a cada chamada para que testes e o ambiente de homologação possam
// ajustar variáveis sem reiniciar o processo.

const PRODUCAO_URL_PADRAO = "https://centralatualpet.com.br";

const lerBooleano = (valor, padrao) => {
  if (valor === undefined || valor === "") return padrao;
  return String(valor).trim().toLowerCase() === "true";
};

const lerInteiro = (valor, padrao, minimo, maximo) => {
  if (valor === undefined || valor === "") return padrao;
  const numero = Number(valor);
  return Number.isInteger(numero) && numero >= minimo && numero <= maximo ? numero : padrao;
};

const lerLista = (valor) => String(valor || "")
  .split(",")
  .map((item) => item.trim().toLowerCase())
  .filter(Boolean);

const normalizarUrl = (url) => String(url || "").trim().replace(/\/+$/, "");

export const emProducao = () => process.env.NODE_ENV === "production";

// URL pública confiável usada em todos os links enviados por e-mail.
// Nunca é derivada do cabeçalho Host da requisição (proteção contra
// Host Header Injection e Open Redirect).
export const urlPublicaApp = () => {
  const configurada = normalizarUrl(process.env.APP_PUBLIC_URL);
  if (configurada) return configurada;
  if (emProducao()) return PRODUCAO_URL_PADRAO;
  const primeiraOrigem = normalizarUrl(String(process.env.FRONTEND_URL || "").split(",")[0]);
  return primeiraOrigem || "http://localhost:5173";
};

export const configEmail = () => ({
  habilitado: lerBooleano(process.env.EMAIL_ENABLED, false),
  apiKey: process.env.RESEND_API_KEY || "",
  remetente: process.env.EMAIL_FROM || "",
  responderPara: process.env.EMAIL_REPLY_TO || "",
  limiteDiario: lerInteiro(process.env.EMAIL_LIMITE_DIARIO, 100, 1, 1_000_000),
  limiteMensal: lerInteiro(process.env.EMAIL_LIMITE_MENSAL, 3000, 1, 10_000_000),
  // Parte da franquia diária/mensal reservada aos e-mails críticos de segurança.
  reservaCriticaPercentual: lerInteiro(process.env.EMAIL_RESERVA_CRITICA_PCT, 20, 0, 90),
  alertaPercentual: lerInteiro(process.env.EMAIL_ALERTA_PCT, 80, 10, 100),
  timeoutMs: lerInteiro(process.env.EMAIL_TIMEOUT_MS, 8000, 1000, 30000),
  maxTentativas: lerInteiro(process.env.EMAIL_MAX_TENTATIVAS, 3, 1, 5),
  // Fora de produção, só estes destinatários (e-mails ou @domínios) recebem mensagens reais.
  destinatariosPermitidos: lerLista(process.env.EMAIL_DESTINATARIOS_PERMITIDOS),
  contatoSuporte: process.env.SUPORTE_EMAIL_CONTATO || "",
});

export const configSenha = () => ({
  // NIST SP 800-63B-4: 15 caracteres quando a senha é o único fator (o 2FA é opcional).
  tamanhoMinimo: lerInteiro(process.env.SENHA_TAMANHO_MINIMO, 15, 15, 64),
  // Ligada por padrão em produção (k-anonimato; falha de rede não bloqueia).
  verificarVazamento: lerBooleano(process.env.SENHA_VERIFICAR_VAZAMENTO, emProducao()),
  bcryptCusto: lerInteiro(process.env.BCRYPT_CUSTO, 12, 4, 15),
});

export const configTokens = () => ({
  resetSenhaMinutos: lerInteiro(process.env.RESET_SENHA_EXPIRACAO_MINUTOS, 30, 5, 240),
  verificacaoEmailHoras: lerInteiro(process.env.VERIFICACAO_EMAIL_EXPIRACAO_HORAS, 48, 1, 168),
  alteracaoEmailHoras: lerInteiro(process.env.ALTERACAO_EMAIL_EXPIRACAO_HORAS, 24, 1, 72),
  solicitacaoPublicaHoras: lerInteiro(process.env.LGPD_CONFIRMACAO_EXPIRACAO_HORAS, 48, 1, 168),
});

export const configMfa = () => ({
  chave: process.env.MFA_ENCRYPTION_KEY || "",
  perfisObrigatorios: lerLista(process.env.MFA_OBRIGATORIO_PERFIS),
  emissor: process.env.MFA_EMISSOR || "Central Atual Pet",
});

export const configSessao = () => ({
  // Após a transição (8h com o JWT_EXPIRES_IN padrão), tokens sem sessão podem ser recusados.
  exigirIdentificador: lerBooleano(process.env.SESSAO_EXIGIR_ID, false),
  atualizarUltimoUsoMs: 5 * 60 * 1000,
});

export const configPrivacidade = () => ({
  // Interruptor de emergência: desliga o aceite obrigatório sem depender do banco.
  aceiteDesativadoPorAmbiente: lerBooleano(process.env.ACEITE_OBRIGATORIO_DESATIVADO, false),
  exigirEmailVerificado: lerBooleano(process.env.EXIGIR_EMAIL_VERIFICADO, false),
  emailContato: process.env.PRIVACIDADE_EMAIL_CONTATO || "",
  prazoInternoDias: lerInteiro(process.env.LGPD_PRAZO_INTERNO_DIAS, 15, 1, 90),
});

const chaveMfaValida = (valor) => {
  try {
    return Buffer.from(valor, "base64").length === 32;
  } catch {
    return false;
  }
};

// Validações adicionadas a validateEnv(); não exigem nada quando os recursos estão desligados.
export const validarConfigSeguranca = () => {
  const problemas = [];
  const email = configEmail();

  if (email.habilitado) {
    if (!email.apiKey) problemas.push("RESEND_API_KEY (EMAIL_ENABLED=true)");
    // Só a chave (re_...), sem "Bearer", aspas ou espaços.
    else if (!/^re_[A-Za-z0-9_]+$/.test(email.apiKey)) problemas.push("RESEND_API_KEY no formato re_... (sem prefixo, aspas ou espaços)");
    if (!email.remetente) problemas.push("EMAIL_FROM (EMAIL_ENABLED=true)");
  }

  if (process.env.APP_PUBLIC_URL) {
    try {
      const url = new URL(process.env.APP_PUBLIC_URL);
      if (emProducao() && url.protocol !== "https:") problemas.push("APP_PUBLIC_URL com https em produção");
    } catch {
      problemas.push("APP_PUBLIC_URL como URL válida");
    }
  }

  if (process.env.MFA_ENCRYPTION_KEY && !chaveMfaValida(process.env.MFA_ENCRYPTION_KEY)) {
    problemas.push("MFA_ENCRYPTION_KEY com 32 bytes em base64");
  }

  return problemas;
};
