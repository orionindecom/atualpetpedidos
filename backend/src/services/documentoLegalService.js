import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { configPrivacidade } from "../config/seguranca.js";
import {
  AceiteDocumento,
  ConfiguracaoPrivacidade,
  DocumentoLegal,
  TIPOS_DOCUMENTO,
} from "../models/privacidade.js";
import Usuario from "../models/Usuario.js";
import { contextoRequisicao, sha256 } from "../utils/seguranca.js";

// Documentos legais versionados e aceite obrigatório.

const TIPOS_COM_MANIFESTACAO = Object.entries(TIPOS_DOCUMENTO)
  .filter(([, meta]) => meta.manifestacao)
  .map(([tipo]) => tipo);

export const calcularHashDocumento = ({ tipo, versao, titulo, conteudo }) => sha256(
  ["documento-legal-v1", tipo, versao, titulo, conteudo].join("\n")
);

const filtroVigente = (tipo, agora = new Date()) => ({ tipo, status: "publicado", vigenciaEm: { $lte: agora } });

export const obterVigente = (tipo) => DocumentoLegal.findOne(filtroVigente(tipo))
  .sort({ vigenciaEm: -1, ordem: -1 })
  .lean();

export const listarPublicados = (tipo) => DocumentoLegal.find({ tipo, status: "publicado" })
  .sort({ ordem: -1 })
  .select("tipo versao titulo resumoAlteracoes hashConteudo ordem publicadoEm vigenciaEm exigeNovoAceite")
  .lean();

// ---------------------------------------------------------------------------
// Requisitos de aceite (cache de 30 s por instância).
const CACHE_MS = 30_000;
let cacheRequisitos = null;

export const limparCacheRequisitos = () => {
  cacheRequisitos = null;
};

const requisitosVazios = () => ({ aceiteObrigatorio: false, perfisExigidos: [], documentos: {} });

const carregarRequisitos = async () => {
  const agora = new Date();
  const [config, ...porTipo] = await Promise.all([
    ConfiguracaoPrivacidade.findById("privacidade").lean(),
    ...TIPOS_COM_MANIFESTACAO.map((tipo) => DocumentoLegal.find(filtroVigente(tipo, agora))
      .sort({ ordem: -1 })
      .select("tipo versao titulo ordem hashConteudo exigeNovoAceite vigenciaEm")
      .lean()),
  ]);
  const documentos = {};
  TIPOS_COM_MANIFESTACAO.forEach((tipo, indice) => {
    const publicados = porTipo[indice];
    if (!publicados.length) return;
    const vigente = publicados[0];
    // Versão mínima exigida: a mais recente que pediu novo aceite (a primeira sempre pede).
    const exigido = publicados.find((doc) => doc.exigeNovoAceite || doc.ordem === 1) || publicados[publicados.length - 1];
    documentos[tipo] = {
      manifestacao: TIPOS_DOCUMENTO[tipo].manifestacao,
      vigente: { id: String(vigente._id), versao: vigente.versao, ordem: vigente.ordem, titulo: vigente.titulo },
      ordemMinima: exigido.ordem,
    };
  });
  return {
    aceiteObrigatorio: Boolean(config?.aceiteObrigatorio) && !configPrivacidade().aceiteDesativadoPorAmbiente,
    aceiteObrigatorioConfigurado: Boolean(config?.aceiteObrigatorio),
    perfisExigidos: config?.perfisExigidos || [],
    documentos,
  };
};

export const obterRequisitosAceite = async () => {
  if (mongoose.connection.readyState !== 1) return requisitosVazios();
  if (cacheRequisitos && cacheRequisitos.expira > Date.now()) return cacheRequisitos.valor;
  const valor = await carregarRequisitos();
  cacheRequisitos = { valor, expira: Date.now() + CACHE_MS };
  return valor;
};

/**
 * Documentos cuja manifestação está pendente para o usuário.
 * Com `ignorarObrigatoriedade`, informa pendências mesmo com o bloqueio desligado.
 */
export const pendenciasDeAceite = (usuario, requisitos, { ignorarObrigatoriedade = false } = {}) => {
  if (!usuario || !requisitos) return [];
  if (!ignorarObrigatoriedade) {
    if (!requisitos.aceiteObrigatorio) return [];
    if (!requisitos.perfisExigidos.includes(usuario.tipo)) return [];
  }
  const aceites = usuario.aceitesVigentes || {};
  return Object.entries(requisitos.documentos)
    .filter(([tipo, info]) => !aceites[tipo] || Number(aceites[tipo].ordem || 0) < info.ordemMinima)
    .map(([tipo, info]) => ({ tipo, manifestacao: info.manifestacao, ...info.vigente }));
};

/**
 * Registra o aceite dos Termos e a ciência da Política (manifestações separadas).
 * Exige que os IDs correspondam às versões vigentes no momento do registro.
 */
export const registrarManifestacoes = async ({ usuario, manifestacoes, req, origem, sessaoId = null }) => {
  const contexto = contextoRequisicao(req);
  const registrados = [];
  for (const { tipo, documentoId, confirmado } of manifestacoes) {
    const meta = TIPOS_DOCUMENTO[tipo];
    if (!meta?.manifestacao) throw Object.assign(new Error("Tipo de documento sem manifestação"), { status: 400 });
    if (confirmado !== true) throw Object.assign(new Error(`Confirme ${meta.manifestacao === "aceite" ? "o aceite" : "a ciência"} de ${meta.titulo}.`), { status: 400 });
    const vigente = await obterVigente(tipo);
    if (!vigente || String(vigente._id) !== String(documentoId)) {
      throw Object.assign(new Error(`${meta.titulo} foi atualizado. Recarregue a página e leia a versão vigente.`), { status: 409, code: "DOCUMENTO_DESATUALIZADO" });
    }
    let aceite;
    try {
      aceite = await AceiteDocumento.create({
        usuarioId: usuario._id,
        documentoId: vigente._id,
        tipoDocumento: tipo,
        versao: vigente.versao,
        ordem: vigente.ordem,
        hashDocumento: vigente.hashConteudo,
        manifestacao: meta.manifestacao,
        origem,
        sessaoId,
        ip: contexto.ip,
        dispositivo: contexto.dispositivo,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      aceite = await AceiteDocumento.findOne({ usuarioId: usuario._id, documentoId: vigente._id }).lean();
    }
    await Usuario.updateOne(
      { _id: usuario._id },
      { $set: { [`aceitesVigentes.${tipo}`]: { documentoId: vigente._id, versao: vigente.versao, ordem: vigente.ordem, em: aceite.registradoEm } } }
    );
    registrados.push({ tipo, versao: vigente.versao, registradoEm: aceite.registradoEm, manifestacao: meta.manifestacao });
  }
  return registrados;
};

// ---------------------------------------------------------------------------
// Gestão administrativa (somente rascunhos podem ser editados ou excluídos).
const DIRETORIO_MINUTAS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "legal", "minutas");

export const carregarMinuta = async (tipo) => {
  if (!Object.hasOwn(TIPOS_DOCUMENTO, tipo)) return null;
  try {
    return await fs.readFile(path.join(DIRETORIO_MINUTAS, `${tipo}.md`), "utf8");
  } catch {
    return null;
  }
};

export const criarRascunho = async ({ tipo, versao, titulo, conteudo, resumoAlteracoes, origem, autorId }) => {
  let texto = conteudo;
  if (origem === "minuta") texto = await carregarMinuta(tipo);
  if (origem === "vigente") texto = (await obterVigente(tipo))?.conteudo;
  if (typeof texto !== "string" || !texto.trim()) {
    throw Object.assign(new Error("Conteúdo do documento não informado ou minuta indisponível."), { status: 400 });
  }
  return DocumentoLegal.create({
    tipo,
    versao,
    titulo: titulo || TIPOS_DOCUMENTO[tipo].titulo,
    conteudo: texto,
    resumoAlteracoes: resumoAlteracoes || "",
    criadoPor: autorId,
  });
};

export const atualizarRascunho = (id, campos) => DocumentoLegal.findOneAndUpdate(
  { _id: id, status: "rascunho" },
  { $set: { ...campos, atualizadoEm: new Date() } },
  { returnDocument: "after", runValidators: true }
).lean();

export const excluirRascunho = (id) => DocumentoLegal.deleteOne({ _id: id, status: "rascunho" });

export const publicarDocumento = async ({ id, vigenciaEm, exigeNovoAceite, autorId }) => {
  const rascunho = await DocumentoLegal.findOne({ _id: id, status: "rascunho" }).lean();
  if (!rascunho) throw Object.assign(new Error("Rascunho não encontrado ou já publicado."), { status: 404 });
  // Minutas trazem marcações de informações da empresa ainda não preenchidas.
  if (`${rascunho.titulo}\n${rascunho.conteudo}`.toUpperCase().includes("[[PENDENTE")) {
    throw Object.assign(new Error("O documento ainda contém marcações [[PENDENTE: ...]]. Preencha todas antes de publicar."), { status: 409, code: "DOCUMENTO_COM_PENDENCIAS" });
  }
  const agora = new Date();
  const vigencia = vigenciaEm ? new Date(vigenciaEm) : agora;
  if (Number.isNaN(vigencia.getTime()) || vigencia.getTime() < agora.getTime() - 60_000) {
    throw Object.assign(new Error("A vigência não pode ser anterior à publicação."), { status: 400 });
  }
  if (vigencia.getTime() > agora.getTime() + 180 * 24 * 60 * 60 * 1000) {
    throw Object.assign(new Error("A vigência deve ocorrer em até 180 dias."), { status: 400 });
  }
  for (let tentativa = 0; tentativa < 3; tentativa += 1) {
    const ultimo = await DocumentoLegal.findOne({ tipo: rascunho.tipo, ordem: { $type: "number" } }).sort({ ordem: -1 }).select("ordem").lean();
    const ordem = (ultimo?.ordem || 0) + 1;
    try {
      const publicado = await DocumentoLegal.findOneAndUpdate(
        { _id: id, status: "rascunho" },
        {
          $set: {
            status: "publicado",
            ordem,
            hashConteudo: calcularHashDocumento(rascunho),
            exigeNovoAceite: ordem === 1 ? true : Boolean(exigeNovoAceite),
            publicadoPor: autorId,
            publicadoEm: agora,
            vigenciaEm: vigencia,
            atualizadoEm: agora,
          },
        },
        { returnDocument: "after" }
      ).lean();
      if (!publicado) throw Object.assign(new Error("Rascunho já publicado por outra pessoa."), { status: 409 });
      limparCacheRequisitos();
      return publicado;
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }
  }
  throw Object.assign(new Error("Não foi possível reservar a numeração da versão. Tente novamente."), { status: 409 });
};

export const atualizarConfiguracao = async ({ aceiteObrigatorio, perfisExigidos, autorId }) => {
  const config = await ConfiguracaoPrivacidade.findOneAndUpdate(
    { _id: "privacidade" },
    { $set: { aceiteObrigatorio, perfisExigidos, alteradoPor: autorId, alteradoEm: new Date() } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  ).lean();
  limparCacheRequisitos();
  return config;
};

export const TIPOS_MANIFESTACAO = TIPOS_COM_MANIFESTACAO;
