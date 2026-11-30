import dotenv from "dotenv";
import mongoose from "mongoose";
import { validateEnv } from "./config/env.js";
import { connectDB } from "./config/db.js";
import { createApp } from "./app.js";

dotenv.config({ quiet: true });

const app = createApp();

const PORT = process.env.PORT || 5000;
let server;
let shuttingDown = false;

const shutdown = (signal) => {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  console.log(`Encerramento iniciado por ${signal}`);

  const forceExitTimer = setTimeout(() => {
    console.error("Tempo limite de encerramento excedido");
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  server.close(async () => {
    await mongoose.disconnect();
    clearTimeout(forceExitTimer);
    process.exit(0);
  });
};

const startServer = async () => {
  validateEnv();
  await connectDB();

  server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Servidor rodando na porta ${PORT}`);
  });

  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 5000;

  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
};

startServer().catch((error) => {
  const message = error?.message?.startsWith("Configuração obrigatória")
    ? error.message
    : "Falha ao iniciar o servidor";

  console.error(message);
  process.exit(1);
});
