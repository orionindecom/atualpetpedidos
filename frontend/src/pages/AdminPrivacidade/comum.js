import { useCallback, useEffect, useState } from "react";
import api from "../../api/axios";
import { apiMessage } from "../../utils/linkToken";

export const data = (valor) => (valor ? new Date(valor).toLocaleString("pt-BR") : "—");
export const dataCurta = (valor) => (valor ? new Date(valor).toLocaleDateString("pt-BR") : "—");

export const TIPOS_DOCUMENTO = {
  termos_uso: "Termos de Uso",
  politica_privacidade: "Política de Privacidade",
  politica_cookies: "Política de Cookies",
  aviso_privacidade_natal_2026: "Aviso de Privacidade — Natal 2026",
};

export const STATUS_SOLICITACAO = {
  aguardando_confirmacao: ["Aguardando confirmação", "neutral"],
  aberta: ["Aberta", "info"],
  em_analise: ["Em análise", "info"],
  aguardando_titular: ["Aguardando titular", "warning"],
  concluida: ["Concluída", "success"],
  indeferida: ["Indeferida", "danger"],
  cancelada: ["Cancelada", "neutral"],
};

// Carregamento padrão: busca ao montar e sempre que a rota mudar; `recarregar` repete a busca.
export const useCarregar = (rota) => {
  const [versao, setVersao] = useState(0);
  const [estado, setEstado] = useState({ carregando: true, dados: null, erro: "" });
  useEffect(() => {
    let ativo = true;
    api.get(rota)
      .then(({ data: resposta }) => { if (ativo) setEstado({ carregando: false, dados: resposta, erro: "" }); })
      .catch((error) => { if (ativo) setEstado({ carregando: false, dados: null, erro: apiMessage(error, "Não foi possível carregar.") }); });
    return () => { ativo = false; };
  }, [rota, versao]);
  const recarregar = useCallback(() => setVersao((atual) => atual + 1), []);
  return [estado, recarregar];
};

export const baixarArquivo = async (rota, nome) => {
  const resposta = await api.get(rota, { responseType: "blob" });
  const url = URL.createObjectURL(resposta.data);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
