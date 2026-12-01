import mongoose from "mongoose";

export const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

export const validateObjectIdParam = (paramName = "id") => (req, res, next) => {
  if (!isValidObjectId(req.params[paramName])) {
    return res.status(400).json({
      message: "Identificador inválido",
    });
  }

  return next();
};

export const isNonEmptyString = (value, maxLength = 255) => (
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.trim().length <= maxLength
);

export const isOptionalString = (value, maxLength = 1000) => (
  value === undefined ||
  value === null ||
  (typeof value === "string" && value.length <= maxLength)
);

export const isValidEmail = (email) => (
  typeof email === "string" &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
  email.length <= 254
);

// Tamanho da senha (NIST SP 800-63B-4: mínimo de 15 quando a senha é o único fator).
// Conta caracteres Unicode, sem truncar; o teto em bytes protege contra entradas enormes.
export const SENHA_MINIMO = 15;
export const SENHA_MAXIMO = 128;
export const SENHA_MAXIMO_BYTES = 1024;

export const tamanhoSenha = (password) => [...String(password ?? "")].length;

export const isStrongEnoughPassword = (password) => (
  typeof password === "string" &&
  tamanhoSenha(password) >= SENHA_MINIMO &&
  tamanhoSenha(password) <= SENHA_MAXIMO &&
  Buffer.byteLength(password, "utf8") <= SENHA_MAXIMO_BYTES
);

export const toPositiveNumber = (value) => {
  const numberValue = Number(value);

  if (!Number.isFinite(numberValue) || numberValue <= 0) {
    return null;
  }

  return numberValue;
};

export const sendServerError = (res, fallbackMessage = "Erro interno do servidor") => (
  res.status(500).json({
    message: fallbackMessage,
  })
);

