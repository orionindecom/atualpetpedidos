import express from "express";
import { configPrivacidade } from "../config/seguranca.js";
import { CATEGORIAS_SOLICITACAO, DocumentoLegal, TIPOS_DOCUMENTO } from "../models/privacidade.js";
import { natalConsultaLimiter, privacidadePublicaLimiter, tokenPublicoLimiter } from "../middlewares/rateLimitMiddleware.js";
import { listarPublicados, obterVigente } from "../services/documentoLegalService.js";
import { consumirLimite, limiteDistribuido } from "../services/limiteDistribuidoService.js";
import { abrirSolicitacaoPublica, confirmarSolicitacaoPublica } from "../services/privacidadeService.js";
import { esperar, hashEmail, ipDaRequisicao } from "../utils/seguranca.js";
import { tratar } from "../utils/respostas.js";

// Rotas públicas (sem login): documentos legais vigentes e canal do titular.

export const legalPublicRoutes = express.Router();
export const privacidadePublicRoutes = express.Router();

const tipoValido = (req, res, next) => (
  Object.hasOwn(TIPOS_DOCUMENTO, req.params.tipo) ? next() : res.status(404).json({ message: "Documento não encontrado." })
);

const apresentar = (documento) => documento && {
  id: documento._id,
  tipo: documento.tipo,
  titulo: documento.titulo,
  versao: documento.versao,
  conteudo: documento.conteudo,
  resumoAlteracoes: documento.resumoAlteracoes,
  hashConteudo: documento.hashConteudo,
  publicadoEm: documento.publicadoEm,
  vigenciaEm: documento.vigenciaEm,
  manifestacao: TIPOS_DOCUMENTO[documento.tipo].manifestacao,
};

legalPublicRoutes.use(natalConsultaLimiter);

legalPublicRoutes.get("/documentos", tratar(async (req, res) => {
  const lista = await Promise.all(Object.keys(TIPOS_DOCUMENTO).map(async (tipo) => {
    const vigente = await obterVigente(tipo);
    return { tipo, titulo: TIPOS_DOCUMENTO[tipo].titulo, publicado: Boolean(vigente), versao: vigente?.versao || null, vigenciaEm: vigente?.vigenciaEm || null, id: vigente?._id || null };
  }));
  res.setHeader("Cache-Control", "public, max-age=60");
  return res.json({ documentos: lista });
}));

legalPublicRoutes.get("/documentos/:tipo", tipoValido, tratar(async (req, res) => {
  const vigente = await obterVigente(req.params.tipo);
  if (!vigente) {
    return res.status(404).json({ code: "DOCUMENTO_EM_ELABORACAO", message: "Documento em elaboração. A versão oficial será publicada após validação jurídica.", titulo: TIPOS_DOCUMENTO[req.params.tipo].titulo });
  }
  res.setHeader("Cache-Control", "public, max-age=60");
  return res.json({ documento: apresentar(vigente) });
}));

legalPublicRoutes.get("/documentos/:tipo/versoes", tipoValido, tratar(async (req, res) => (
  res.json({ versoes: await listarPublicados(req.params.tipo) })
)));

legalPublicRoutes.get("/documentos/:tipo/versoes/:versao", tipoValido, tratar(async (req, res) => {
  if (!/^\d{1,3}(\.\d{1,3}){0,2}$/.test(req.params.versao)) return res.status(404).json({ message: "Versão não encontrada." });
  const documento = await DocumentoLegal.findOne({ tipo: req.params.tipo, versao: req.params.versao, status: "publicado" }).lean();
  if (!documento) return res.status(404).json({ message: "Versão não encontrada." });
  return res.json({ documento: apresentar(documento) });
}));

// ---------------------------------------------------------------------------
privacidadePublicRoutes.get("/canal", natalConsultaLimiter, (req, res) => res.json({
  emailContato: configPrivacidade().emailContato || null,
  categorias: Object.entries(CATEGORIAS_SOLICITACAO)
    .filter(([categoria]) => categoria !== "encerramento_conta")
    .map(([categoria, meta]) => ({ categoria, rotulo: meta.rotulo })),
}));

const solicitacaoIpLimiter = limiteDistribuido({
  prefixo: "lgpd-publica-ip",
  max: 10,
  janelaMs: 24 * 60 * 60 * 1000,
  chave: ipDaRequisicao,
  mensagem: "Muitas solicitações a partir desta conexão. Tente novamente amanhã ou use o e-mail de contato.",
});

const MENSAGEM_PUBLICA = "Se o e-mail informado for válido, você receberá um link para confirmar a solicitação. O prazo começa após a confirmação.";

privacidadePublicRoutes.post("/solicitacoes", privacidadePublicaLimiter, solicitacaoIpLimiter, async (req, res) => {
  const inicio = Date.now();
  const { nome, email, relacao, categoria, descricao, website } = req.body || {};
  // Campo-isca: robôs preenchem; a resposta é a mesma.
  if (website) {
    await esperar(800);
    return res.status(202).json({ message: MENSAGEM_PUBLICA });
  }
  try {
    const limite = typeof email === "string"
      ? await consumirLimite(`lgpd-publica-email:${hashEmail(email)}`, { max: 3, janelaMs: 24 * 60 * 60 * 1000 })
      : { permitido: true };
    if (limite.permitido) await abrirSolicitacaoPublica({ nome, email, relacao, categoria, descricao, req });
  } catch (error) {
    if (error?.status === 400) return res.status(400).json({ message: error.message });
  }
  const restante = 800 - (Date.now() - inicio);
  if (restante > 0) await esperar(restante);
  return res.status(202).json({ message: MENSAGEM_PUBLICA });
});

privacidadePublicRoutes.post("/solicitacoes/confirmar", tokenPublicoLimiter, tratar(async (req, res) => {
  const resultado = await confirmarSolicitacaoPublica({ token: req.body?.token });
  return res.json({ message: "Solicitação confirmada. Enviamos o protocolo para o seu e-mail.", ...resultado });
}));
