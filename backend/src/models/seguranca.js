import mongoose from "mongoose";

// Modelos de segurança da conta: sessões, tokens de uso único, contadores
// distribuídos (limites e franquia de e-mails), envios de e-mail e eventos.
// Todos usam TTL para descarte automático conforme a política de retenção.

const { Schema } = mongoose;
const DIA_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Sessão autenticada. O JWT carrega o identificador (sid); revogar a sessão
// invalida o token imediatamente, mesmo antes da expiração.
const sessaoSchema = new Schema(
  {
    usuarioId: { type: Schema.Types.ObjectId, ref: "Usuario", required: true },
    criadaEm: { type: Date, required: true, default: Date.now },
    ultimoUsoEm: { type: Date, required: true, default: Date.now },
    expiraEm: { type: Date, required: true },
    revogadaEm: { type: Date, default: null },
    motivoRevogacao: { type: String, maxlength: 60, default: null },
    navegador: { type: String, maxlength: 40 },
    sistema: { type: String, maxlength: 40 },
    dispositivo: { type: String, enum: ["computador", "celular", "tablet", "desconhecido"], default: "desconhecido" },
    ip: { type: String, maxlength: 64 },
    mfa: { type: Boolean, default: false },
    expurgarEm: { type: Date, required: true },
  },
  { versionKey: false }
);
sessaoSchema.index({ usuarioId: 1, revogadaEm: 1, expiraEm: -1 });
sessaoSchema.index({ expurgarEm: 1 }, { expireAfterSeconds: 0 });
export const Sessao = mongoose.model("Sessao", sessaoSchema, "sessoes");

// ---------------------------------------------------------------------------
// Tokens de uso único enviados por e-mail. Apenas o hash SHA-256 é armazenado.
export const TIPOS_TOKEN = Object.freeze([
  "reset_senha",
  "verificacao_email",
  "confirmacao_novo_email",
  "confirmacao_email_antigo",
  "cancelamento_alteracao_email",
  "confirmacao_solicitacao_lgpd",
]);

const tokenSegurancaSchema = new Schema(
  {
    tipo: { type: String, enum: TIPOS_TOKEN, required: true },
    usuarioId: { type: Schema.Types.ObjectId, ref: "Usuario", default: null },
    referenciaId: { type: Schema.Types.ObjectId, default: null },
    tokenHash: { type: String, required: true },
    dados: { type: Schema.Types.Mixed, default: undefined },
    criadoEm: { type: Date, required: true, default: Date.now },
    expiraEm: { type: Date, required: true },
    usadoEm: { type: Date, default: null },
    invalidadoEm: { type: Date, default: null },
    expurgarEm: { type: Date, required: true },
  },
  { versionKey: false }
);
tokenSegurancaSchema.index({ tokenHash: 1 }, { unique: true });
tokenSegurancaSchema.index({ usuarioId: 1, tipo: 1, usadoEm: 1, invalidadoEm: 1 });
tokenSegurancaSchema.index({ referenciaId: 1, tipo: 1 });
tokenSegurancaSchema.index({ expurgarEm: 1 }, { expireAfterSeconds: 0 });
export const TokenSeguranca = mongoose.model("TokenSeguranca", tokenSegurancaSchema, "tokens_seguranca");

// ---------------------------------------------------------------------------
// Contadores atômicos compartilhados entre instâncias do Cloud Run.
const contadorUsoSchema = new Schema(
  {
    _id: { type: String, required: true },
    count: { type: Number, required: true, default: 0 },
    expiraEm: { type: Date, required: true },
  },
  { versionKey: false }
);
contadorUsoSchema.index({ expiraEm: 1 }, { expireAfterSeconds: 0 });
export const ContadorUso = mongoose.model("ContadorUso", contadorUsoSchema, "contadores_uso");

// ---------------------------------------------------------------------------
// Registro de entregas de e-mail. Guarda só o hash e uma versão mascarada do
// destinatário; nunca o conteúdo da mensagem nem links com tokens.
export const STATUS_EMAIL = Object.freeze([
  "pendente",
  "enviado",
  "falhou",
  "bloqueado_cota",
  "desativado",
  "ignorado_ambiente",
]);

const emailEnvioSchema = new Schema(
  {
    chaveIdempotencia: { type: String, required: true, maxlength: 256 },
    tipo: { type: String, required: true, maxlength: 60 },
    prioridade: { type: String, enum: ["critica", "normal"], required: true },
    usuarioId: { type: Schema.Types.ObjectId, ref: "Usuario", default: null },
    destinatarioHash: { type: String, required: true },
    destinatarioMascarado: { type: String, required: true, maxlength: 120 },
    status: { type: String, enum: STATUS_EMAIL, required: true, default: "pendente" },
    tentativas: { type: Number, default: 0 },
    provedor: { type: String, maxlength: 30 },
    provedorMensagemId: { type: String, maxlength: 120 },
    erroCodigo: { type: String, maxlength: 80 },
    criadoEm: { type: Date, required: true, default: Date.now },
    atualizadoEm: { type: Date, required: true, default: Date.now },
    enviadoEm: { type: Date },
    expurgarEm: { type: Date, required: true, default: () => new Date(Date.now() + 180 * DIA_MS) },
  },
  { versionKey: false }
);
emailEnvioSchema.index({ chaveIdempotencia: 1 }, { unique: true });
emailEnvioSchema.index({ criadoEm: -1 });
emailEnvioSchema.index({ status: 1, criadoEm: -1 });
emailEnvioSchema.index({ expurgarEm: 1 }, { expireAfterSeconds: 0 });
export const EmailEnvio = mongoose.model("EmailEnvio", emailEnvioSchema, "emails_envios");

// ---------------------------------------------------------------------------
// Eventos de segurança e auditoria administrativa (append-only).
export const TIPOS_EVENTO = Object.freeze([
  "login_sucesso",
  "login_falha",
  "login_bloqueado",
  "login_mfa_falha",
  "logout",
  "senha_recuperacao_solicitada",
  "senha_redefinida",
  "senha_alterada",
  "email_alteracao_solicitada",
  "email_alterado",
  "email_alteracao_cancelada",
  "email_verificado",
  "sessao_encerrada",
  "sessoes_encerradas",
  "mfa_ativado",
  "mfa_desativado",
  "mfa_codigos_regenerados",
  "mfa_codigo_recuperacao_usado",
  "mfa_redefinido_admin",
  "perfil_atualizado",
  "aceite_registrado",
  "consentimento_registrado",
  "dados_exportados",
  "solicitacao_lgpd_aberta",
  "solicitacao_lgpd_atualizada",
  "encerramento_solicitado",
  "conta_encerrada",
  "documento_legal_criado",
  "documento_legal_publicado",
  "documento_legal_excluido",
  "configuracao_privacidade_alterada",
  "comunicacao_termos_enviada",
  "auditoria_exportada",
  "email_cota_alerta",
  "email_falha",
  "retencao_configurada",
  "retencao_simulada",
  "retencao_executada",
  "retencao_bloqueio",
]);

const eventoSegurancaSchema = new Schema(
  {
    tipo: { type: String, enum: TIPOS_EVENTO, required: true },
    categoria: { type: String, enum: ["conta", "admin", "sistema"], required: true, default: "conta" },
    usuarioId: { type: Schema.Types.ObjectId, ref: "Usuario", default: null },
    atorId: { type: Schema.Types.ObjectId, ref: "Usuario", default: null },
    em: { type: Date, required: true, default: Date.now },
    // IP completo: registro de acesso a aplicação (Marco Civil, art. 15), acesso restrito.
    ip: { type: String, maxlength: 64 },
    dispositivo: { type: String, maxlength: 90 },
    detalhes: { type: Schema.Types.Mixed, default: undefined },
    expurgarEm: { type: Date, required: true, default: () => new Date(Date.now() + 400 * DIA_MS) },
  },
  { versionKey: false }
);
eventoSegurancaSchema.index({ usuarioId: 1, em: -1 });
eventoSegurancaSchema.index({ categoria: 1, em: -1 });
eventoSegurancaSchema.index({ tipo: 1, em: -1 });
eventoSegurancaSchema.index({ expurgarEm: 1 }, { expireAfterSeconds: 0 });

const bloquearAlteracao = function bloquearAlteracao() {
  throw new Error("Eventos de segurança não podem ser alterados");
};
for (const operacao of ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace"]) {
  eventoSegurancaSchema.pre(operacao, bloquearAlteracao);
}
export const EventoSeguranca = mongoose.model("EventoSeguranca", eventoSegurancaSchema, "eventos_seguranca");
