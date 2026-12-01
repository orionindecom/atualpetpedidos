import dotenv from "dotenv";
import { gerarHashSenha } from "../utils/senhaHash.js";
import Usuario from "../models/Usuario.js";
import { connectDB } from "../config/db.js";
import {
  isStrongEnoughPassword,
  isValidEmail,
} from "../utils/validation.js";
import { assertMutationAllowed } from "../utils/scriptSafety.js";

dotenv.config({ quiet: true });

const resetAdminPassword = async () => {
  try {
    assertMutationAllowed({ action: "redefinir senha de administrador" });

    const adminEmail = process.env.ADMIN_EMAIL;
    const adminPassword = process.env.ADMIN_PASSWORD;

    if (!isValidEmail(adminEmail)) {
      console.error("ADMIN_EMAIL inválido.");
      process.exit(1);
    }

    if (!isStrongEnoughPassword(adminPassword)) {
      console.error(
        "ADMIN_PASSWORD deve possuir pelo menos 15 caracteres."
      );
      process.exit(1);
    }

    await connectDB();

    const admin = await Usuario.findOne({
      email: adminEmail.trim().toLowerCase(),
      tipo: "admin",
    });

    if (!admin) {
      console.error("Administrador não encontrado.");
      process.exit(1);
    }

    const senhaHash = await gerarHashSenha(adminPassword, 10);

    admin.senha = senhaHash;

    // Invalida todos os tokens antigos
    admin.tokenVersion = (admin.tokenVersion || 0) + 1;

    await admin.save();

    console.log("✅ Senha do administrador atualizada com sucesso.");
    console.log("✅ Todos os tokens antigos foram invalidados.");

    process.exit(0);
  } catch (error) {
    console.error("Erro ao atualizar senha:", error);
    process.exit(1);
  }
};

resetAdminPassword();
