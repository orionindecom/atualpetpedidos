import { sendServerError } from "./validation.js";

// Envolve handlers assíncronos: erros de negócio (com `status`) viram respostas
// controladas; qualquer outro erro vira 500 genérico, sem detalhes internos.
export const tratar = (handler) => async (req, res, next) => {
  try {
    return await handler(req, res, next);
  } catch (error) {
    if (error?.status && error.status < 500) {
      return res.status(error.status).json({ message: error.message, ...(error.code ? { code: error.code } : {}) });
    }
    if (error?.status === 503) return res.status(503).json({ message: error.message, code: error.code });
    if (error?.name === "ValidationError") return res.status(400).json({ message: "Dados inválidos." });
    if (error?.code === 11000) return res.status(409).json({ message: "Registro duplicado." });
    return sendServerError(res);
  }
};

export const texto = (valor, maximo = 255) => (typeof valor === "string" ? valor.trim().slice(0, maximo) : "");
export const textoOpcional = (valor) => (typeof valor === "string" ? valor : undefined);
