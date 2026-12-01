#!/usr/bin/env node
// Bloqueia commits com segredos ou arquivos de credenciais.
// Usado pelo hook .githooks/pre-commit (ativar com: git config core.hooksPath .githooks).
// Complementa o Gitleaks (.gitleaks.toml), que é usado quando está instalado.
// Nunca imprime o valor encontrado: apenas o arquivo, a linha e a regra.

import { execFileSync } from "node:child_process";

const ARQUIVOS_PROIBIDOS = [
  /(^|\/)\.env$/,
  /(^|\/)\.env\.(?!example$)[^/]+$/,
  /\.(pem|key|p12|pfx)$/i,
  /(^|\/)(service-account|credentials|gcp-key)[^/]*\.json$/i,
  /(^|\/)privado\//,
  /(^|\/)backup-natal-2026\//,
];

const REGRAS = [
  ["URI do MongoDB com senha", /mongodb(?:\+srv)?:\/\/[^:\s"'/<>]+:[^@\s"'/<>]{6,}@[a-z0-9.-]+/i],
  ["Chave da Resend", /\bre_[A-Za-z0-9_]{20,}\b/],
  ["JWT_SECRET literal", /JWT_SECRET\s*(?:=|:|\|\|=)\s*["'`]?[^\s"'`$]{16,}/],
  ["Segredo da Cloudinary", /CLOUDINARY_API_SECRET\s*=\s*["']?[A-Za-z0-9_-]{20,}/],
  ["Chave de cifragem do 2FA", /MFA_ENCRYPTION_KEY\s*=\s*["']?[A-Za-z0-9+/]{43}=/],
  ["Chave privada", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["Chave de conta de serviço do Google", /"private_key_id"\s*:\s*"[a-f0-9]{20,}"/],
  ["Token do GitHub", /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
];

// Valores fictícios de testes, exemplos e homologação.
const PERMITIDOS = /(teste|test|homolog|ficticio|fictícia|substitua|exemplo|example|usuario:senha@cluster|segredo-[a-z-]+-com-mais-de-)/i;

const git = (args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const arquivos = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR"]).split("\n").filter(Boolean);
const problemas = [];

for (const arquivo of arquivos) {
  if (ARQUIVOS_PROIBIDOS.some((regex) => regex.test(arquivo))) {
    problemas.push(`${arquivo}: arquivo de credenciais ou dados privados não pode ser versionado`);
    continue;
  }
  if (/(^|\/)(node_modules|dist)\//.test(arquivo) || /package-lock\.json$/.test(arquivo)) continue;
  let conteudo;
  try {
    conteudo = git(["show", `:${arquivo}`]);
  } catch {
    continue;
  }
  if (conteudo.includes("\u0000")) continue;
  conteudo.split("\n").forEach((linha, indice) => {
    for (const [nome, regex] of REGRAS) {
      const achado = linha.match(regex);
      if (achado && !PERMITIDOS.test(achado[0])) problemas.push(`${arquivo}:${indice + 1}: ${nome}`);
    }
  });
}

if (problemas.length) {
  console.error("Commit bloqueado: possível segredo nos arquivos preparados.");
  for (const problema of problemas) console.error(`  - ${problema}`);
  console.error("Remova o segredo (use o Secret Manager) e tente novamente. Valores fictícios devem conter 'teste' ou 'exemplo'.");
  process.exit(1);
}
