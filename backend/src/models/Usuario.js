import mongoose from "mongoose";

const usuarioSchema = new mongoose.Schema(
    {
        nomeResponsavel: {
            type: String,
            required: true,
            trim: true,
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        senha: {
            type: String,
            required: true,
        },

        tipo: {
            type: String,
            enum: ["admin", "comercial", "vendedor", "marketing", "logistica", "cliente", "groomer"],
            default: "cliente",
        },

        permissoes: { type: mongoose.Schema.Types.Mixed, default: undefined },
        historicoAdministrativo: [{
            _id: false,
            acao: { type: String, enum: ['criacao', 'edicao', 'vendedor'] },
            autorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' },
            em: { type: Date, default: Date.now },
            antes: mongoose.Schema.Types.Mixed,
            depois: mongoose.Schema.Types.Mixed,
        }],
        vendedorResponsavelId: { type: mongoose.Schema.Types.ObjectId, ref: "Usuario", default: undefined },
        razaoSocial: {
            type: String,
            trim: true,
        },

        nomeFantasia: {
            type: String,
            trim: true,
        },

        // Campo legado mantido por compatibilidade; armazena CPF ou CNPJ normalizado.
        cnpj: {
            type: String,
            trim: true,
            unique: true,
            sparse: true,
        },

        telefone: {
            type: String,
            trim: true,
        },

        whatsapp: {
            type: String,
            trim: true,
        },

        cidade: {
            type: String,
            trim: true,
        },

        estado: {
            type: String,
            trim: true,
            uppercase: true,
        },

        nomeProfissional: {
            type: String,
            trim: true,
        },

        instagram: {
            type: String,
            trim: true,
        },

        tiktok: {
            type: String,
            trim: true,
        },

        observacaoCadastro: {
            type: String,
            trim: true,
        },

        tabelaPrecoId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "TabelaPreco"
        },

        statusCadastro: {
            type: String,
            enum: ["pendente", "aprovado", "reprovado", "inativo"],
            default: "pendente",
        },

        aprovadoEm: {
            type: Date,
        },

        ativo: {
            type: Boolean,
            default: true,
        },

        tokenVersion: {
            type: Number,
            default: 0,
        },

        ultimoLogin: {
            type: Date,
        },

        // Verificação de e-mail: contas antigas permanecem sem data (sem evidência).
        emailVerificadoEm: {
            type: Date,
            default: null,
        },

        senhaAlteradaEm: {
            type: Date,
        },

        // Alteração de e-mail aguardando confirmações (o e-mail atual só muda ao final).
        alteracaoEmail: {
            type: new mongoose.Schema({
                novoEmail: { type: String, lowercase: true, trim: true },
                solicitadaEm: Date,
                expiraEm: Date,
                exigeConfirmacaoAntigo: Boolean,
                novoConfirmadoEm: Date,
                antigoConfirmadoEm: Date,
            }, { _id: false }),
            default: undefined,
        },

        // Autenticação em dois fatores (TOTP). Segredos cifrados e fora das consultas padrão.
        mfa: {
            ativo: { type: Boolean, default: false },
            segredoCifrado: { type: String, select: false },
            segredoPendenteCifrado: { type: String, select: false },
            pendenteCriadoEm: { type: Date, select: false },
            ultimoPasso: { type: Number, select: false },
            codigosRecuperacao: { type: [String], select: false, default: undefined },
            ativadoEm: Date,
            codigosGeradosEm: Date,
        },

        // Resumo do último aceite/ciência por tipo de documento (fonte: AceiteDocumento).
        aceitesVigentes: {
            type: mongoose.Schema.Types.Mixed,
            default: undefined,
        },

        // Encerramento efetivo da conta (dados elegíveis anonimizados).
        encerradaEm: {
            type: Date,
            default: null,
        },

        // Anonimização pela política de retenção (sem pedido do titular).
        anonimizadoEm: {
            type: Date,
        },
    },
    {
        timestamps: true,
    }
);

usuarioSchema.index({ vendedorResponsavelId: 1, tipo: 1 });
usuarioSchema.index({ tipo: 1, statusCadastro: 1, ativo: 1, createdAt: -1 });

export default mongoose.model("Usuario", usuarioSchema);
