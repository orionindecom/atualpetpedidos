import api from "../../api/axios";
import { getAuthSession } from "../../utils/authSession";

// Registra a escolha no histórico de consentimentos quando há sessão ativa.
// Sem sessão, a escolha fica só no navegador.
export const registerConsent = (concedido, origem) => {
  if (!getAuthSession()) return Promise.resolve(false);
  return api.post("/conta/consentimentos", { finalidade: "conteudo_incorporado", concedido, origem })
    .then(() => true)
    .catch(() => false);
};
