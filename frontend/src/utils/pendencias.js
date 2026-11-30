// Destino da tela que regulariza a conta quando o backend informa uma pendência
// (aceite obrigatório, 2FA obrigatório ou e-mail não verificado).
export const destinoDaPendencia = (pendencia, pathname) => {
  if (pendencia === "ACEITE_PENDENTE" && pathname !== "/atualizacao-termos") return "/atualizacao-termos";
  if (["MFA_OBRIGATORIO", "EMAIL_NAO_VERIFICADO"].includes(pendencia) && pathname !== "/minha-conta") {
    return pendencia === "MFA_OBRIGATORIO" ? "/minha-conta?aba=seguranca" : "/minha-conta";
  }
  return null;
};
