import axios from "axios";
import { clearAuthSession } from "../utils/authSession";
import { notifyProductionDemandUpdate, pauseAutomaticRefresh } from "../utils/productionDemandUpdates";

const normalizeBaseURL = (url) => url.replace(/\/+$/, "");
const configuredBaseURL = import.meta.env.VITE_API_URL?.trim();
const hasAbsoluteBaseURL = /^https?:\/\//i.test(configuredBaseURL || "");

const apiBaseURL = normalizeBaseURL(
  import.meta.env.DEV && !hasAbsoluteBaseURL
    ? "http://localhost:5000/api"
    : configuredBaseURL || "/api"
);

const api = axios.create({
  baseURL: apiBaseURL,
  timeout: 30000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

api.interceptors.response.use(
  (response) => {
    notifyProductionDemandUpdate(response.config);
    return response;
  },
  (error) => {
    // Limite de requisições atingido: as atualizações automáticas aguardam o
    // tempo indicado pelo servidor em vez de insistir e prolongar o bloqueio.
    if (error.response?.status === 429) {
      pauseAutomaticRefresh(error.response.headers?.["retry-after"]);
    }

    // Pendências validadas no backend (aceite obrigatório, 2FA obrigatório,
    // e-mail não verificado): leva o usuário à tela que regulariza a conta.
    const pendencia = error.response?.status === 403 ? error.response.data?.code : null;
    const destinoPendencia = {
      ACEITE_PENDENTE: "/atualizacao-termos",
      MFA_OBRIGATORIO: "/minha-conta?aba=seguranca",
      EMAIL_NAO_VERIFICADO: "/minha-conta",
    }[pendencia];
    if (destinoPendencia) {
      if (!window.location.pathname.startsWith(destinoPendencia.split("?")[0])) {
        window.location.assign(destinoPendencia);
      }
      return Promise.reject(error);
    }

    if (error.response?.status === 401 ||
      (error.response?.status === 403 && error.config?.url === '/auth/me')) {
      clearAuthSession();

      if (!window.location.pathname.includes("/login")) {
        window.location.replace("/login");
      }
    }

    return Promise.reject(error);
  }
);

export default api;
