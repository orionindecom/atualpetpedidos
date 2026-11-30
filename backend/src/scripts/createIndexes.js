import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config({ quiet: true });

const run = async () => {
  if (process.env.CONFIRM_INDEX_CREATION !== "true") {
    throw new Error(
      "Operação bloqueada. Defina CONFIRM_INDEX_CREATION=true após revisar o Atlas."
    );
  }

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI não configurada");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false,
    maxPoolSize: 2,
    serverSelectionTimeoutMS: 10000,
  });

  const models = await Promise.all([
    import("../models/Usuario.js"),
    import("../models/Produto.js"),
    import("../models/TabelaPreco.js"),
    import("../models/PrecoProduto.js"),
    import("../models/Pedido.js"),
    import("../models/ContadorPedido.js"),
    import("../models/OperadorLogistica.js"),
    import("../models/MaterialMarketing.js"),
    import("../models/BannerMarketing.js"),
    import("../models/Treinamento.js"),
    import("../models/ProgressoTreinamento.js"),
    import("../models/NatalLote.js"),
    import("../models/NatalParticipacao.js"),
    import("../models/NatalCupom.js"),
    import("../models/NatalAuditoria.js"),
    import("../models/NatalConta.js"),
    import("../models/NatalMovimentoCupom.js"),
    import("../models/NatalBonificacao.js"),
    import("../models/NatalCompraExterna.js"),
    import("../models/NatalMigracaoExecucao.js"),
    import("../models/NatalSubstituicaoCompra.js"),
  ]);
  const { NatalExportacao } = await import("../models/NatalCampanhaEstado.js");
  const seguranca = await import("../models/seguranca.js");
  const privacidade = await import("../models/privacidade.js");

  // INDEX_MODELS=Pedido limita a execução aos modelos indicados (ex.: publicar só
  // os índices de pedidos sem criar, ao mesmo tempo, índices pendentes de outras coleções).
  const somente = (process.env.INDEX_MODELS || "").split(",").map((nome) => nome.trim()).filter(Boolean);
  const todos = [
    ...models.map((module) => module.default),
    NatalExportacao,
    seguranca.Sessao,
    seguranca.TokenSeguranca,
    seguranca.ContadorUso,
    seguranca.EmailEnvio,
    seguranca.EventoSeguranca,
    privacidade.DocumentoLegal,
    privacidade.AceiteDocumento,
    privacidade.Consentimento,
    privacidade.SolicitacaoTitular,
    privacidade.BloqueioRetencao,
  ];
  const desconhecidos = somente.filter((nome) => !todos.some((model) => model.modelName === nome));
  if (desconhecidos.length > 0) throw new Error(`Modelos desconhecidos em INDEX_MODELS: ${desconhecidos.join(", ")}`);

  for (const model of todos.filter((item) => somente.length === 0 || somente.includes(item.modelName))) {
    await model.createIndexes();
    console.log(`${model.modelName}: índices verificados`);
  }
};

run()
  .catch((error) => {
    console.error(error.message || "Falha ao criar índices");
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
