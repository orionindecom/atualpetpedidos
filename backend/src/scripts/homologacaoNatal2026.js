// Ambiente local de homologação do Natal Premiado 2026.
//
// - Banco MongoDB em memória (mongodb-memory-server): o MONGO_URI do .env é ignorado.
// - Comprovantes ficam em memória: nada é enviado ao Cloudinary.
//   Com HOMOLOG_CLOUDINARY_REAL=true, usa o Cloudinary do .env, mas somente na
//   pasta isolada atualpet/natal-2026-homologacao (nunca a pasta oficial).
// - As datas da campanha são liberadas só neste processo, via NATAL2026_INICIO
//   e NATAL2026_FIM_CADASTROS; o código e a produção mantêm as datas oficiais.
// - Todos os dados somem quando o processo é encerrado.
//
// Uso: npm run homolog:natal  (contas fictícias em CONTAS_HOMOLOGACAO, abaixo)

import bcrypt from "bcryptjs";
import { MongoMemoryReplSet } from "mongodb-memory-server";

if (process.env.NODE_ENV === "production") {
  console.error("Homologação bloqueada: NODE_ENV=production.");
  process.exit(1);
}

export const CONTAS_HOMOLOGACAO = Object.freeze({
  admin: { email: "admin.natal@homologacao.local", senha: "Natal2026!Admin", nome: "Admin Homologação" },
  comercial: { email: "leticia.natal@homologacao.local", senha: "Natal2026!Leticia", nome: "Letícia (Comercial)" },
  distribuidor: { email: "distribuidor.natal@homologacao.local", senha: "Natal2026!Distribuidor", nome: "João Distribuidor" },
  logistica: { email: "logistica.natal@homologacao.local", senha: "Natal2026!Logistica", nome: "Equipe Logística (homologação)" },
  operador: { nome: "Operador Homologação", pin: "4826" },
});

const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const mongoUri = replSet.getUri("natal-homologacao");
if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(mongoUri)) {
  console.error("Homologação bloqueada: o banco não é local.");
  process.exit(1);
}

const CLOUDINARY_REAL = process.env.HOMOLOG_CLOUDINARY_REAL === "true";

// Definidas antes de carregar o servidor: o dotenv não sobrescreve variáveis existentes.
Object.assign(process.env, {
  NODE_ENV: "development",
  PORT: process.env.HOMOLOG_PORT || "5000",
  MONGO_URI: mongoUri,
  MONGO_AUTO_INDEX: "true",
  JWT_SECRET: "homologacao-natal-2026-segredo-local-ficticio-0001",
  JWT_EXPIRES_IN: "12h",
  ...(CLOUDINARY_REAL ? {
    NATAL2026_CLOUDINARY_PASTA: "atualpet/natal-2026-homologacao/comprovantes",
  } : {
    CLOUDINARY_CLOUD_NAME: "homologacao-sem-cloudinary",
    CLOUDINARY_API_KEY: "homologacao-sem-cloudinary",
    CLOUDINARY_API_SECRET: "homologacao-sem-cloudinary",
  }),
  CORS_ORIGIN: "http://localhost:5173,http://127.0.0.1:5173",
  FRONTEND_URL: "http://localhost:5173",
  NATAL2026_INICIO: process.env.NATAL2026_INICIO || "2026-10-29T00:00:00.000-03:00",
  NATAL2026_FIM_CADASTROS: process.env.NATAL2026_FIM_CADASTROS || "2026-12-10T23:59:59.999-03:00",
});

const { criarStorageMemoria, setComprovanteStorage } = await import("../services/natalComprovanteService.js");
if (!CLOUDINARY_REAL) setComprovanteStorage(criarStorageMemoria());

const { default: mongoose } = await import("mongoose");
await mongoose.connect(mongoUri);
const { default: Usuario } = await import("../models/Usuario.js");
const { default: TabelaPreco } = await import("../models/TabelaPreco.js");
const { default: Produto } = await import("../models/Produto.js");
const { default: PrecoProduto } = await import("../models/PrecoProduto.js");
const { default: Pedido } = await import("../models/Pedido.js");
const { gerarNumeroPedido } = await import("../utils/gerarNumeroPedido.js");
const { NATAL_2026 } = await import("../config/natalPremiado2026.js");

const tabela = await TabelaPreco.create({ nome: "Tabela Homologação Natal", tipo: "distribuidor", ativa: true });
const produtos = await Produto.create([
  { nome: "Shampoo Profissional 5L (homologação)", linha: "Banho", categoria: "Shampoo", descricao: "Produto fictício de homologação" },
  { nome: "Condicionador Profissional 5L (homologação)", linha: "Banho", categoria: "Condicionador", descricao: "Produto fictício de homologação" },
  { nome: "Perfume Pet 1L (homologação)", linha: "Finalização", categoria: "Perfume", descricao: "Produto fictício de homologação" },
]);
const precos = [1000, 500, 250];
await PrecoProduto.create(produtos.map((produto, indice) => ({ produtoId: produto._id, tabelaPrecoId: tabela._id, valor: precos[indice] })));

const criarConta = async (tipo, conta, extra = {}) => Usuario.create({
  nomeResponsavel: conta.nome,
  email: conta.email,
  senha: await bcrypt.hash(conta.senha, 10),
  tipo,
  statusCadastro: "aprovado",
  aprovadoEm: new Date(),
  ...extra,
});

await criarConta("admin", CONTAS_HOMOLOGACAO.admin);
await criarConta("comercial", CONTAS_HOMOLOGACAO.comercial);
const distribuidor = await criarConta("cliente", CONTAS_HOMOLOGACAO.distribuidor, {
  nomeFantasia: "Distribuidora Homologação Natal",
  razaoSocial: "Distribuidora Homologação Natal LTDA",
  cnpj: "11222333000181",
  telefone: "11987654321",
  whatsapp: "11987654321",
  cidade: "São Paulo",
  estado: "SP",
  tabelaPrecoId: tabela._id,
});

// Pedido inicial de R$ 12.000 (12 × R$ 1.000), aguardando aprovação.
const agora = new Date();
const pedido = await Pedido.create({
  numeroPedido: await gerarNumeroPedido(),
  clienteId: distribuidor._id,
  origem: "cliente",
  nomeResponsavel: distribuidor.nomeResponsavel,
  nomeFantasiaCliente: distribuidor.nomeFantasia,
  razaoSocialCliente: distribuidor.razaoSocial,
  cnpjCliente: distribuidor.cnpj,
  emailCliente: distribuidor.email,
  whatsappCliente: distribuidor.whatsapp,
  tabelaPrecoId: tabela._id,
  nomeTabela: tabela.nome,
  dia: agora.getDate(),
  mes: agora.getMonth() + 1,
  ano: agora.getFullYear(),
  itens: [{ produtoId: produtos[0]._id, nomeProduto: produtos[0].nome, quantidade: 12, valorUnitario: 1000, subtotal: 12000 }],
  valorTotal: 12000,
  status: "aguardando_aprovacao",
  conferenciaObrigatoria: true,
  fechamentoLogisticoObrigatorio: true,
  observacao: "Pedido fictício de homologação do Natal Premiado 2026",
});

// Cenários do modelo cumulativo: link antigo já divulgado e distribuidor com pedido aprovado.
const { default: NatalLote } = await import("../models/NatalLote.js");
const { gerarCodigoPublico } = await import("../services/natalBaseService.js");
const { ativarCumulativo, concederBeneficios, executarMigracao } = await import("../services/natalMigracaoService.js");
const dadosPedido = (cliente, valorTotal, status, extra = {}) => ({
  numeroPedido: `HOMOLOG-${valorTotal}-${status}`,
  clienteId: cliente._id,
  origem: "cliente",
  nomeResponsavel: cliente.nomeResponsavel,
  nomeFantasiaCliente: cliente.nomeFantasia,
  razaoSocialCliente: cliente.razaoSocial,
  cnpjCliente: cliente.cnpj,
  emailCliente: cliente.email,
  whatsappCliente: cliente.whatsapp,
  tabelaPrecoId: tabela._id,
  nomeTabela: tabela.nome,
  dia: agora.getDate(),
  mes: agora.getMonth() + 1,
  ano: agora.getFullYear(),
  itens: [{ produtoId: produtos[0]._id, nomeProduto: produtos[0].nome, quantidade: valorTotal / 1000, valorUnitario: 1000, subtotal: valorTotal }],
  valorTotal,
  status,
  observacao: "Pedido fictício de homologação do Natal Premiado 2026",
  ...extra,
});
const distribuidorCumulativo = await criarConta("cliente", {
  nome: "Marina Cumulativa",
  email: "cumulativo.natal@homologacao.local",
  senha: CONTAS_HOMOLOGACAO.distribuidor.senha,
}, {
  nomeFantasia: "Distribuidora Ciclos",
  razaoSocial: "Distribuidora Ciclos LTDA",
  cnpj: "11444777000161",
  telefone: "11987654322",
  whatsapp: "11987654322",
  cidade: "São Paulo",
  estado: "SP",
  tabelaPrecoId: tabela._id,
});
const pedidoLegado = await Pedido.create(dadosPedido(distribuidor, 20000, "aprovado"));
const faixaLegado = NATAL_2026.faixas[1];
await NatalLote.create({
  pedidoId: pedidoLegado._id,
  numeroPedido: pedidoLegado.numeroPedido,
  clienteId: distribuidor._id,
  distribuidorNome: distribuidor.nomeFantasia,
  codigoPublico: gerarCodigoPublico(),
  pedidoAprovadoEm: agora,
  valorAprovadoInicial: 20000,
  valorAtual: 20000,
  faixaMaxima: { ...faixaLegado },
  cuponsConcedidos: faixaLegado.cupons,
  criadoPor: { usuarioTipo: "sistema" },
});
await Pedido.create(dadosPedido(distribuidorCumulativo, 52000, "aprovado"));
await executarMigracao({ operador: "Homologação" });
await concederBeneficios({ operador: "Homologação" });
await ativarCumulativo({ operador: "Homologação" });
// Múltiplos cupons por cadastro, ligados pelo mesmo procedimento da produção.
if (process.env.HOMOLOG_MULTIPLOS_CUPONS !== "false") {
  const { ativarMultiplosCupons, migrarMultiplosCupons } = await import("../services/natalMultiplosCuponsService.js");
  await migrarMultiplosCupons({ operador: "Homologação" });
  await ativarMultiplosCupons({ operador: "Homologação" });
}

// Cenários operacionais (Necessidade de Produção 2.0, pedidos alterados e
// confirmação de entrega após envio direto). HOMOLOG_OPERACIONAL=false desliga.
if (process.env.HOMOLOG_OPERACIONAL !== "false") {
  const { default: OperadorLogistica } = await import("../models/OperadorLogistica.js");
  const { applyAdminOrderEdit } = await import("../utils/pedidoEdicaoAdmin.js");
  const { buildStatusHistoryEntry, initializeOrderItemSeparation } = await import("../utils/pedidoLogistica.js");
  const admin = await Usuario.findOne({ tipo: "admin" });
  const comercial = await Usuario.findOne({ tipo: "comercial" });
  await criarConta("logistica", CONTAS_HOMOLOGACAO.logistica);
  await OperadorLogistica.create({
    nome: CONTAS_HOMOLOGACAO.operador.nome,
    pinHash: await bcrypt.hash(CONTAS_HOMOLOGACAO.operador.pin, 10),
    ativo: true,
    createdBy: admin._id,
    updatedBy: admin._id,
  });
  const extras = await Produto.create(Array.from({ length: 14 }, (_, indice) => ({
    nome: `Produto operacional ${String(indice + 1).padStart(2, "0")} (homologação)`,
    linha: indice % 2 ? "Banho" : "Finalização",
    categoria: indice % 3 ? "Shampoo" : "Perfume",
    descricao: "Produto fictício de homologação",
  })));
  await PrecoProduto.create(extras.map((produto) => ({ produtoId: produto._id, tabelaPrecoId: tabela._id, valor: 50 })));
  const catalogo = [...produtos, ...extras];
  const clientes = [distribuidor, distribuidorCumulativo];
  const aprovacao = (quando) => ({ aprovadoEm: quando, usuarioId: admin._id, usuarioNome: admin.nomeResponsavel, usuarioTipo: "admin" });
  const criarOperacional = async ({ cliente, itens, status, minutosAtras }) => {
    const criadoEm = new Date(agora.getTime() - minutosAtras * 60000);
    const pedidoOperacional = new Pedido({
      ...dadosPedido(cliente, 0, status),
      numeroPedido: await gerarNumeroPedido(),
      itens: itens.map(([indice, quantidade, separada]) => ({
        ...initializeOrderItemSeparation({
          produtoId: catalogo[indice]._id, nomeProduto: catalogo[indice].nome, quantidade,
          valorUnitario: 50, subtotal: 50 * quantidade,
        }),
        ...(separada !== undefined ? { quantidadeSeparada: separada, situacaoSeparacao: separada >= quantidade ? "completo" : separada === 0 ? "indisponivel" : "parcial" } : {}),
      })),
      valorTotal: itens.reduce((total, [, quantidade]) => total + 50 * quantidade, 0),
      conferenciaObrigatoria: true,
      fechamentoLogisticoObrigatorio: true,
      aprovacao: aprovacao(criadoEm),
      historicoStatus: [
        buildStatusHistoryEntry({ statusAnterior: "aguardando_aprovacao", novoStatus: "aprovado", usuario: admin, now: criadoEm }),
        ...(status === "separando" ? [buildStatusHistoryEntry({ statusAnterior: "aprovado", novoStatus: "separando", usuario: admin, now: criadoEm })] : []),
      ],
      observacao: "Pedido operacional fictício de homologação",
    });
    pedidoOperacional.createdAt = criadoEm;
    await pedidoOperacional.save();
    return pedidoOperacional;
  };
  const separando = [];
  for (let indice = 0; indice < 9; indice += 1) {
    separando.push(await criarOperacional({
      cliente: clientes[indice % 2],
      status: "separando",
      minutosAtras: 600 - indice * 30,
      itens: [[indice % 17, 10 + indice, indice % 4 === 0 ? undefined : 4], [(indice + 3) % 17, 6, 6], [(indice + 5) % 17, 8, indice % 3]],
    }));
  }
  // Alteração comercial depois da entrada em separação: vira "pedido alterado".
  for (const alvo of separando.slice(0, 2)) {
    const atual = await Pedido.findById(alvo._id).select("+historicoAlteracoes +ocorrencias +historicoStatus +historicoConferencias");
    const itensEditados = atual.itens.map((item) => item.toObject());
    itensEditados[0] = { ...itensEditados[0], quantidade: itensEditados[0].quantidade + 6, subtotal: 50 * (itensEditados[0].quantidade + 6) };
    itensEditados.push({ produtoId: catalogo[16]._id, nomeProduto: catalogo[16].nome, quantidade: 5, valorUnitario: 50, subtotal: 250 });
    applyAdminOrderEdit({
      pedido: atual,
      itensPedido: itensEditados,
      valorTotal: itensEditados.reduce((total, item) => total + item.subtotal, 0),
      observacao: atual.observacao,
      usuario: comercial,
    });
    await atual.save();
  }
  // Produto removido depois de separado: devolução ao estoque pendente.
  {
    const alvo = separando[2];
    const atual = await Pedido.findById(alvo._id).select("+historicoAlteracoes +ocorrencias +historicoStatus +historicoConferencias");
    const separadoCompleto = atual.itens.find((item) => Number(item.quantidadeSeparada) > 0);
    const itensEditados = atual.itens.filter((item) => item !== separadoCompleto).map((item) => item.toObject());
    applyAdminOrderEdit({
      pedido: atual,
      itensPedido: itensEditados,
      valorTotal: itensEditados.reduce((total, item) => total + item.subtotal, 0),
      observacao: atual.observacao,
      usuario: comercial,
    });
    await atual.save();
  }

  // Envio direto pelo Admin, aguardando a confirmação do distribuidor.
  const enviado = await criarOperacional({ cliente: distribuidor, status: "aprovado", minutosAtras: 1200, itens: [[1, 3]] });
  await Pedido.updateOne({ _id: enviado._id }, {
    $set: { status: "enviado", dataEnvio: agora },
    $push: { historicoStatus: { ...buildStatusHistoryEntry({ statusAnterior: "aprovado", novoStatus: "enviado", usuario: admin, observacao: "Admin utilizou o avanço direto para Enviado. Etapas intermediárias ignoradas.", now: agora }), acao: "envio_direto_admin" } },
  });
}

// Segurança da conta e LGPD: e-mails ficam em memória (nada é enviado) e podem
// ser lidos em http://127.0.0.1:5001 para homologar recuperação de senha,
// confirmações e solicitações. A chave do 2FA é aleatória a cada execução.
Object.assign(process.env, {
  EMAIL_ENABLED: "true",
  EMAIL_FROM: "Central Homologação <no-reply@homologacao.local>",
  // Valor fictício só para a validação de configuração: o provedor em memória substitui a Resend.
  RESEND_API_KEY: "re_homologacao_ficticia_sem_envio",
  APP_PUBLIC_URL: "http://localhost:5173",
  MFA_ENCRYPTION_KEY: process.env.HOMOLOG_MFA_KEY || (await import("node:crypto")).randomBytes(32).toString("base64"),
});
const { definirProvedorEmail } = await import("../services/email/emailService.js");
const { criarProvedorMemoria, criarProvedorResend } = await import("../services/email/provedores.js");
const caixaHomologacao = criarProvedorMemoria();

// HOMOLOG_EMAIL_REAL_PARA=<e-mail autorizado>: envia de verdade pela Resend SOMENTE
// para esse endereço (chave lida do Secret Manager, nunca impressa) e mantém a
// cópia local em http://127.0.0.1:5001. Cria a conta "Conta de teste real" com esse e-mail.
const emailReal = String(process.env.HOMOLOG_EMAIL_REAL_PARA || "").trim().toLowerCase();
if (emailReal) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailReal)) {
    console.error("HOMOLOG_EMAIL_REAL_PARA inválido.");
    process.exit(1);
  }
  const { spawnSync } = await import("node:child_process");
  const conta = process.env.GCLOUD_ACCOUNT || "";
  if (conta && !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(conta)) process.exit(1);
  const leitura = spawnSync(process.platform === "win32" ? "gcloud.cmd" : "gcloud", [
    "secrets", "versions", "access", "latest", "--secret=atualpet-resend-api-key", "--project=atualpet-b2b", ...(conta ? [`--account=${conta}`] : []),
  ], { encoding: "utf8", shell: process.platform === "win32" });
  const chave = leitura.status === 0 ? leitura.stdout.trim() : "";
  if (!/^re_[A-Za-z0-9_]+$/.test(chave)) {
    console.error("Não foi possível ler a chave da Resend no Secret Manager.");
    process.exit(1);
  }
  const resend = criarProvedorResend(chave);
  Object.assign(process.env, { EMAIL_FROM: "Central Atual Pet <no-reply@mail.centralatualpet.com.br>", RESEND_API_KEY: chave });
  definirProvedorEmail({
    nome: "resend+homologacao",
    async enviar(mensagem) {
      await caixaHomologacao.enviar(mensagem);
      if (mensagem.para !== emailReal) return { id: "somente-local" };
      return resend.enviar(mensagem);
    },
  });
  const { gerarHashSenha } = await import("../utils/senhaHash.js");
  await Usuario.create({
    nomeResponsavel: "Conta de teste real",
    email: emailReal,
    senha: await gerarHashSenha(process.env.HOMOLOG_SENHA_TESTE_REAL || "conta de teste real da homologacao", 10),
    tipo: "cliente",
    statusCadastro: "aprovado",
    ativo: true,
    tabelaPrecoId: tabela._id,
    razaoSocial: "Conta de Teste Real LTDA",
    nomeFantasia: "Conta de Teste Real",
  });
} else {
  definirProvedorEmail(caixaHomologacao);
}
const { createServer } = await import("node:http");
createServer((req, res) => {
  const escapar = (valor) => String(valor).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const itens = [...caixaHomologacao.mensagens].reverse().map((m) => (
    `<article style="border:1px solid #ccc;margin:12px 0;padding:12px"><strong>${escapar(m.assunto)}</strong><br><small>Para: ${escapar(m.para)} · ${m.enviadoEm.toISOString()}</small><pre style="white-space:pre-wrap">${escapar(m.texto)}</pre></article>`
  )).join("");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`<!doctype html><title>Caixa de homologação</title><body style="font-family:sans-serif;max-width:900px;margin:auto"><h1>E-mails de homologação (${caixaHomologacao.mensagens.length})</h1>${itens || "<p>Nenhum e-mail.</p>"}</body>`);
}).listen(Number(process.env.HOMOLOG_EMAIL_PORT || 5001), "127.0.0.1");

await import("../server.js");

console.log([
  "",
  "=== Homologação Natal Premiado 2026 pronta (banco em memória) ===",
  `Backend:  http://localhost:${process.env.PORT}/api`,
  "Frontend: http://localhost:5173",
  `Campanha liberada de ${NATAL_2026.inicio.toISOString()} a ${NATAL_2026.fimCadastros.toISOString()}`,
  `Pedido de R$ 12.000 aguardando aprovação: ${pedido.numeroPedido}`,
  "Contas fictícias: CONTAS_HOMOLOGACAO em src/scripts/homologacaoNatal2026.js",
  CLOUDINARY_REAL ? "Comprovantes: Cloudinary real, pasta atualpet/natal-2026-homologacao/comprovantes" : "Comprovantes: em memória",
  `E-mails (em memória): http://127.0.0.1:${process.env.HOMOLOG_EMAIL_PORT || 5001}`,
  "",
].join("\n"));

const encerrar = async () => {
  await mongoose.disconnect().catch(() => {});
  await replSet.stop().catch(() => {});
};
process.once("SIGINT", encerrar);
process.once("SIGTERM", encerrar);
