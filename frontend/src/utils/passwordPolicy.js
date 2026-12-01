// Política de senha usada nas telas (cópia de apresentação da regra do backend,
// que é a fonte de verdade: backend/src/services/senhaPolicyService.js).
// NIST SP 800-63B-4: mínimo de 15 caracteres; frases-senha; sem regras de composição.
export const PASSWORD_MIN = 15;
export const PASSWORD_MAX = 128;
export const PASSWORD_HINT = `Mínimo de ${PASSWORD_MIN} caracteres. Use uma frase com várias palavras; espaços e acentos são permitidos.`;

// Conta caracteres Unicode (emoji e acentos contam como um), sem truncar.
export const passwordLength = (value) => [...String(value ?? "")].length;

export const passwordLengthError = (value) => {
  const length = passwordLength(value);
  if (length < PASSWORD_MIN) return `A senha deve ter pelo menos ${PASSWORD_MIN} caracteres.`;
  if (length > PASSWORD_MAX) return `A senha deve ter no máximo ${PASSWORD_MAX} caracteres.`;
  return "";
};
