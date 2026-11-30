// Manifestações enviadas no cadastro: { tipo: { documentoId, confirmado } }.
export const montarAceites = (documentos, marcados) => Object.fromEntries(
  documentos.map((doc) => [doc.tipo, { documentoId: doc.id, confirmado: marcados[doc.tipo] === true }])
);

export const aceitesCompletos = (documentos, marcados) => documentos.every((doc) => marcados[doc.tipo] === true);
