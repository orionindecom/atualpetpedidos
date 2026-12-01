// Liberação dos limites de requisição SOMENTE para varreduras locais (OWASP ZAP)
// em homologação. Exige as três condições: variável explícita, ambiente fora de
// produção e banco MongoDB local (127.0.0.1/localhost). Em produção é ignorada.
const BANCO_LOCAL = /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;

export const limitesDesativadosParaVarredura = () => (
  process.env.HOMOLOG_SEM_LIMITES === "true" &&
  process.env.NODE_ENV !== "production" &&
  BANCO_LOCAL.test(process.env.MONGO_URI || "")
);
