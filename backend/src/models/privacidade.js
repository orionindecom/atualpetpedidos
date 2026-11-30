import mongoose from "mongoose";

// Modelos de privacidade: documentos legais versionados, aceites, consentimentos,
// solicitações de titulares (LGPD) e configuração do aceite obrigatório.

const { Schema } = mongoose;

export const TIPOS_DOCUMENTO = Object.freeze({
  termos_uso: { titulo: "Termos de Uso", manifestacao: "aceite", publico: true },
  politica_privacidade: { titulo: "Política de Privacidade", manifestacao: "ciencia", publico: true },
  politica_cookies: { titulo: "Política de Cookies", manifestacao: null, publico: true },
  aviso_privacidade_natal_2026: { titulo: "Aviso de Privacidade — Natal Premiado Atual Pet 2026", manifestacao: null, publico: true },
});

const CAMPOS_IMUTAVEIS = ["tipo", "versao", "titulo", "conteudo", "hashConteudo", "resumoAlteracoes"];

// ---------------------------------------------------------------------------
const documentoLegalSchema = new Schema(
  {
    tipo: { type: String, enum: Object.keys(TIPOS_DOCUMENTO), required: true },
    versao: { type: String, required: true, trim: true, maxlength: 20, match: /^\d{1,3}(\.\d{1,3}){0,2}$/ },
    titulo: { type: String, required: true, trim: true, maxlength: 160 },
    conteudo: { type: String, required: true, maxlength: 200_000 },
    resumoAlteracoes: { type: String, trim: true, maxlength: 2000, default: "" },
    status: { type: String, enum: ["rascunho", "publicado"], required: true, default: "rascunho" },
    // Sequência por tipo, atribuída na publicação; usada para comparar aceites.
    ordem: { type: Number, default: null },
    hashConteudo: { type: String, default: null },
    exigeNovoAceite: { type: Boolean, default: true },
    criadoPor: { type: Schema.Types.ObjectId, ref: "Usuario" },
    criadoEm: { type: Date, default: Date.now },
    atualizadoEm: { type: Date, default: Date.now },
    publicadoPor: { type: Schema.Types.ObjectId, ref: "Usuario" },
    publicadoEm: { type: Date, default: null },
    vigenciaEm: { type: Date, default: null },
  },
  { versionKey: false }
);
documentoLegalSchema.index({ tipo: 1, versao: 1 }, { unique: true });
documentoLegalSchema.index({ tipo: 1, status: 1, vigenciaEm: -1 });
documentoLegalSchema.index(
  { tipo: 1, ordem: 1 },
  { unique: true, partialFilterExpression: { ordem: { $type: "number" } } }
);

// Documento publicado é imutável: alterações de conteúdo ou exclusões só
// alcançam rascunhos, mesmo que um código futuro tente o contrário.
const atualizacaoTocaCamposProtegidos = (update = {}) => {
  const conjuntos = [update, update.$set, update.$unset, update.$setOnInsert, update.$rename].filter(Boolean);
  return conjuntos.some((conjunto) => Object.keys(conjunto).some((campo) => (
    CAMPOS_IMUTAVEIS.includes(campo) || campo === "status" || campo === "ordem" || campo === "publicadoEm" || campo === "vigenciaEm"
  )));
};

for (const operacao of ["updateOne", "updateMany", "findOneAndUpdate"]) {
  documentoLegalSchema.pre(operacao, function protegerPublicado() {
    if (atualizacaoTocaCamposProtegidos(this.getUpdate())) this.where({ status: "rascunho" });
  });
}
for (const operacao of ["deleteOne", "deleteMany", "findOneAndDelete"]) {
  documentoLegalSchema.pre(operacao, { document: false, query: true }, function apenasRascunho() {
    this.where({ status: "rascunho" });
  });
}
for (const operacao of ["replaceOne", "findOneAndReplace"]) {
  documentoLegalSchema.pre(operacao, () => {
    throw new Error("Documentos legais não podem ser substituídos");
  });
}
documentoLegalSchema.pre("save", function protegerPublicadoSave() {
  if (this.isNew) return;
  if (this.status === "publicado" && !this.isModified("status") && CAMPOS_IMUTAVEIS.some((campo) => this.isModified(campo))) {
    throw new Error("Documento publicado não pode ser alterado");
  }
});
export const DocumentoLegal = mongoose.model("DocumentoLegal", documentoLegalSchema, "documentos_legais");

// ---------------------------------------------------------------------------
// Manifestação do usuário (aceite dos Termos ou ciência da Política). Registro
// imutável: não existe rota para alterar, excluir ou criar em nome de terceiros.
const aceiteDocumentoSchema = new Schema(
  {
    usuarioId: { type: Schema.Types.ObjectId, ref: "Usuario", required: true },
    documentoId: { type: Schema.Types.ObjectId, ref: "DocumentoLegal", required: true },
    tipoDocumento: { type: String, enum: Object.keys(TIPOS_DOCUMENTO), required: true },
    versao: { type: String, required: true },
    ordem: { type: Number, required: true },
    hashDocumento: { type: String, required: true },
    manifestacao: { type: String, enum: ["aceite", "ciencia"], required: true },
    origem: { type: String, enum: ["tela_atualizacao", "cadastro", "minha_conta"], required: true },
    registradoEm: { type: Date, required: true, default: Date.now },
    sessaoId: { type: Schema.Types.ObjectId, default: null },
    // Dados técnicos mínimos para comprovar a manifestação (art. 8º, §2º, LGPD).
    ip: { type: String, maxlength: 64 },
    dispositivo: { type: String, maxlength: 90 },
  },
  { versionKey: false }
);
aceiteDocumentoSchema.index({ usuarioId: 1, documentoId: 1 }, { unique: true });
aceiteDocumentoSchema.index({ documentoId: 1, registradoEm: -1 });
aceiteDocumentoSchema.index({ usuarioId: 1, registradoEm: -1 });
for (const operacao of ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace", "deleteOne", "deleteMany", "findOneAndDelete"]) {
  aceiteDocumentoSchema.pre(operacao, () => {
    throw new Error("Registros de aceite são imutáveis");
  });
}
export const AceiteDocumento = mongoose.model("AceiteDocumento", aceiteDocumentoSchema, "aceites_documentos");

// ---------------------------------------------------------------------------
// Consentimentos opcionais (histórico append-only; vale o registro mais recente).
export const FINALIDADES_CONSENTIMENTO = Object.freeze({
  conteudo_incorporado: "Carregar vídeos de treinamento hospedados no YouTube (cookies de terceiros)",
});

const consentimentoSchema = new Schema(
  {
    usuarioId: { type: Schema.Types.ObjectId, ref: "Usuario", required: true },
    finalidade: { type: String, enum: Object.keys(FINALIDADES_CONSENTIMENTO), required: true },
    concedido: { type: Boolean, required: true },
    versaoTexto: { type: String, required: true, maxlength: 20 },
    origem: { type: String, enum: ["banner", "minha_conta", "player"], required: true },
    registradoEm: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false }
);
consentimentoSchema.index({ usuarioId: 1, finalidade: 1, registradoEm: -1 });
for (const operacao of ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace"]) {
  consentimentoSchema.pre(operacao, () => {
    throw new Error("Histórico de consentimento é imutável");
  });
}
export const Consentimento = mongoose.model("Consentimento", consentimentoSchema, "consentimentos");

// ---------------------------------------------------------------------------
export const CATEGORIAS_SOLICITACAO = Object.freeze({
  // Art. 19, II da LGPD: declaração clara e completa em até 15 dias. O formato
  // simplificado (art. 19, I) é atendido na hora em Minha conta › Privacidade.
  confirmacao_tratamento: { rotulo: "Declaração completa de confirmação de tratamento (art. 19, II)", prazo: "legal", dias: 15 },
  acesso: { rotulo: "Declaração completa de acesso aos dados (art. 19, II)", prazo: "legal", dias: 15 },
  correcao: { rotulo: "Correção de dados incompletos, inexatos ou desatualizados", prazo: "interno" },
  anonimizacao_bloqueio_eliminacao: { rotulo: "Anonimização, bloqueio ou eliminação de dados desnecessários ou excessivos", prazo: "interno" },
  portabilidade: { rotulo: "Portabilidade dos dados", prazo: "interno" },
  informacao_compartilhamento: { rotulo: "Informação sobre compartilhamento", prazo: "interno" },
  revogacao_consentimento: { rotulo: "Revogação de consentimento", prazo: "interno" },
  oposicao: { rotulo: "Oposição ao tratamento", prazo: "interno" },
  eliminacao: { rotulo: "Eliminação de dados tratados com consentimento", prazo: "interno" },
  revisao_decisao_automatizada: { rotulo: "Revisão de decisão automatizada", prazo: "interno" },
  encerramento_conta: { rotulo: "Encerramento de conta", prazo: "interno" },
  outro: { rotulo: "Outra solicitação de privacidade", prazo: "interno" },
});

export const STATUS_SOLICITACAO = Object.freeze({
  aguardando_confirmacao: "Aguardando confirmação do e-mail",
  aberta: "Aberta",
  em_analise: "Em análise",
  aguardando_titular: "Aguardando informações do titular",
  concluida: "Concluída",
  indeferida: "Indeferida (com justificativa)",
  cancelada: "Cancelada",
});
export const STATUS_FINAIS_SOLICITACAO = Object.freeze(["concluida", "indeferida", "cancelada"]);

const historicoSolicitacaoSchema = new Schema(
  {
    em: { type: Date, required: true, default: Date.now },
    autorId: { type: Schema.Types.ObjectId, ref: "Usuario", default: null },
    autorTipo: { type: String, enum: ["titular", "admin", "sistema"], required: true },
    acao: { type: String, required: true, maxlength: 60 },
    statusAnterior: { type: String },
    statusNovo: { type: String },
    nota: { type: String, maxlength: 4000 },
    visivelTitular: { type: Boolean, default: false },
  },
  { _id: false, versionKey: false }
);

const solicitacaoTitularSchema = new Schema(
  {
    protocolo: { type: String, required: true },
    origem: { type: String, enum: ["conta", "canal_publico"], required: true },
    usuarioId: { type: Schema.Types.ObjectId, ref: "Usuario", default: null },
    solicitante: {
      nome: { type: String, required: true, trim: true, maxlength: 120 },
      email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
      relacao: { type: String, enum: ["usuario", "participante_campanha", "pet_shop", "representante", "outro"], default: "outro" },
    },
    identidadeVerificada: { type: String, enum: ["sessao_autenticada", "email_confirmado", "pendente"], required: true },
    categoria: { type: String, enum: Object.keys(CATEGORIAS_SOLICITACAO), required: true },
    descricao: { type: String, required: true, trim: true, maxlength: 4000 },
    status: { type: String, enum: Object.keys(STATUS_SOLICITACAO), required: true },
    abertaEm: { type: Date, default: null },
    prazoEm: { type: Date, default: null },
    prazoTipo: { type: String, enum: ["legal", "interno"], required: true },
    responsavelId: { type: Schema.Types.ObjectId, ref: "Usuario", default: null },
    resposta: { type: String, trim: true, maxlength: 8000, default: "" },
    encerradaEm: { type: Date, default: null },
    encerramentoContaExecutadoEm: { type: Date, default: null },
    anonimizadaEm: { type: Date },
    historico: { type: [historicoSolicitacaoSchema], default: [] },
    criadaEm: { type: Date, default: Date.now },
    atualizadaEm: { type: Date, default: Date.now },
    // Solicitação pública não confirmada é descartada automaticamente.
    expurgarEm: { type: Date, default: null },
  },
  { versionKey: false }
);
solicitacaoTitularSchema.index({ protocolo: 1 }, { unique: true });
solicitacaoTitularSchema.index({ status: 1, prazoEm: 1 });
solicitacaoTitularSchema.index({ usuarioId: 1, criadaEm: -1 });
solicitacaoTitularSchema.index({ "solicitante.email": 1, criadaEm: -1 });
solicitacaoTitularSchema.index({ expurgarEm: 1 }, { expireAfterSeconds: 0 });
export const SolicitacaoTitular = mongoose.model("SolicitacaoTitular", solicitacaoTitularSchema, "solicitacoes_titulares");

// ---------------------------------------------------------------------------
const contadorProtocoloSchema = new Schema(
  { _id: { type: String, required: true }, seq: { type: Number, required: true, default: 0 } },
  { versionKey: false }
);
export const ContadorProtocolo = mongoose.model("ContadorProtocolo", contadorProtocoloSchema, "contadores_protocolo");

// ---------------------------------------------------------------------------
// Configuração única (documento "privacidade"). O aceite obrigatório começa
// desligado e só é ativado por um administrador, após validação jurídica.
const configuracaoPrivacidadeSchema = new Schema(
  {
    _id: { type: String, default: "privacidade" },
    aceiteObrigatorio: { type: Boolean, default: false },
    perfisExigidos: {
      type: [String],
      default: ["admin", "comercial", "vendedor", "marketing", "logistica", "cliente", "groomer"],
    },
    alteradoPor: { type: Schema.Types.ObjectId, ref: "Usuario", default: null },
    alteradoEm: { type: Date, default: null },
  },
  { versionKey: false }
);
export const ConfiguracaoPrivacidade = mongoose.model("ConfiguracaoPrivacidade", configuracaoPrivacidadeSchema, "configuracoes_privacidade");

// ---------------------------------------------------------------------------
// Retenção e descarte. Os prazos começam vazios: nenhuma categoria fica elegível
// até a empresa definir o prazo e marcar a validação jurídica.
const configuracaoRetencaoSchema = new Schema(
  {
    _id: { type: String, default: "retencao" },
    categorias: { type: Schema.Types.Mixed, default: {} },
    alteradoPor: { type: Schema.Types.ObjectId, ref: "Usuario", default: null },
    alteradoEm: { type: Date, default: null },
  },
  { versionKey: false, minimize: false }
);
export const ConfiguracaoRetencao = mongoose.model("ConfiguracaoRetencao", configuracaoRetencaoSchema, "configuracoes_retencao");

// Bloqueio de descarte de um registro (processo judicial, auditoria, pedido do titular etc.).
const bloqueioRetencaoSchema = new Schema(
  {
    categoria: { type: String, required: true, maxlength: 60 },
    documentoId: { type: Schema.Types.ObjectId, required: true },
    motivo: { type: String, required: true, trim: true, maxlength: 500 },
    criadoPor: { type: Schema.Types.ObjectId, ref: "Usuario", required: true },
    criadoEm: { type: Date, default: Date.now },
    removidoEm: { type: Date, default: null },
    removidoPor: { type: Schema.Types.ObjectId, ref: "Usuario", default: null },
  },
  { versionKey: false }
);
bloqueioRetencaoSchema.index({ categoria: 1, documentoId: 1, removidoEm: 1 });
export const BloqueioRetencao = mongoose.model("BloqueioRetencao", bloqueioRetencaoSchema, "bloqueios_retencao");
