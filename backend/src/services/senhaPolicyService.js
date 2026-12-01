import crypto from "node:crypto";
import { configSenha } from "../config/seguranca.js";
import { SENHA_MAXIMO, SENHA_MAXIMO_BYTES, tamanhoSenha } from "../utils/validation.js";

// Política única de senhas (cadastro, criação pelo administrador, alteração e
// recuperação), alinhada ao NIST SP 800-63B-4 e ao OWASP ASVS 5:
// - mínimo de 15 caracteres (a senha pode ser o único fator, pois o 2FA é opcional);
// - frases-senha com espaços e qualquer caractere Unicode; nenhuma regra de composição;
// - máximo de 128 caracteres (acima dos 64 recomendados) e teto de bytes contra abuso;
// - nada é truncado: o hash usa pré-hash quando passa de 72 bytes (utils/senhaHash.js);
// - bloqueio de senhas comuns, previsíveis ou com dados da conta;
// - verificação de vazamento por k-anonimato (Pwned Passwords), ligada em produção.
// Senhas já existentes continuam válidas: a regra vale só para novas senhas.

const SENHAS_COMUNS = new Set([
  "123456789012345", "1234567890123456", "12345678901234567890", "012345678901234",
  "qwertyuiopasdfg", "qwertyuiopasdfgh", "qwertyuiopasdfghjkl", "1q2w3e4r5t6y7u8i",
  "senhasenhasenha", "senha1234567890", "minhasenhasegura", "minhasenhaforte",
  "minhanovasenha123", "passwordpassword", "password1234567", "iloveyouiloveyou",
  "administrador123", "administrator123", "atualpet12345678", "centralatualpet",
  "centralatualpet2026", "atualpetcentral", "natalpremiado2026", "distribuidor2026",
  "petshop123456789", "trocarsenha12345", "mudarsenha123456", "senhatemporaria",
  "brasilbrasilbrasil", "deusefielsempre", "jesuscristoseusalvador",
]);

const normalizarComparacao = (valor) => String(valor || "")
  .normalize("NFKC")
  .toLowerCase()
  .replace(/\s+/g, "");

// "aaaaaaaa...", "abcabcabc...", "senhasenhasenha" e sequências do teclado/alfabeto.
const repeticaoDeBloco = (senha) => /^(.{1,5})\1+$/.test(senha);
const sequenciaSimples = (senha) => {
  const sequencias = ["01234567890123456789", "abcdefghijklmnopqrstuvwxyz", "qwertyuiopasdfghjklzxcvbnm"];
  const ciclos = sequencias.flatMap((seq) => [seq.repeat(4), seq.split("").reverse().join("").repeat(4)]);
  return ciclos.some((ciclo) => ciclo.includes(senha));
};

export const mensagemTamanho = () => `Use pelo menos ${configSenha().tamanhoMinimo} caracteres. Uma frase com várias palavras é fácil de lembrar e difícil de adivinhar.`;

/**
 * Validação local e síncrona (sem rede). `contexto` traz e-mail e nome da conta.
 * Retorna { valida, mensagem }.
 */
export const validarSenhaLocal = (senha, contexto = {}) => {
  const config = configSenha();
  if (typeof senha !== "string" || !senha) return { valida: false, mensagem: "Informe uma senha." };
  if (Buffer.byteLength(senha, "utf8") > SENHA_MAXIMO_BYTES) return { valida: false, mensagem: "A senha é grande demais." };
  const tamanho = tamanhoSenha(senha);
  if (tamanho < config.tamanhoMinimo) return { valida: false, mensagem: mensagemTamanho() };
  if (tamanho > SENHA_MAXIMO) return { valida: false, mensagem: `Use no máximo ${SENHA_MAXIMO} caracteres.` };
  const normalizada = normalizarComparacao(senha);
  if (SENHAS_COMUNS.has(normalizada) || repeticaoDeBloco(normalizada) || sequenciaSimples(normalizada)) {
    return { valida: false, mensagem: "Essa senha é muito comum ou previsível. Escolha outra." };
  }
  // Repetir o e-mail ou o nome deixa a senha previsível para quem conhece a conta.
  const email = normalizarComparacao(contexto.email);
  const termos = [email, email.split("@")[0], ...String(contexto.nome || "").split(/\s+/).map(normalizarComparacao)]
    .filter((termo) => termo && termo.length >= 4);
  const semTermos = termos.reduce((resto, termo) => resto.split(termo).join(""), normalizada);
  if (semTermos.length < 8) {
    return { valida: false, mensagem: "A senha não pode ser formada principalmente pelo seu e-mail ou nome." };
  }
  return { valida: true };
};

// Consulta "Pwned Passwords" por k-anonimato: só os 5 primeiros caracteres do
// SHA-1 saem do servidor. Falha de rede não bloqueia o usuário.
export const senhaVazada = async (senha, { timeoutMs = 2500, fetchImpl = globalThis.fetch } = {}) => {
  const hash = crypto.createHash("sha1").update(senha, "utf8").digest("hex").toUpperCase();
  const prefixo = hash.slice(0, 5);
  const sufixo = hash.slice(5);
  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), timeoutMs);
  try {
    const resposta = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefixo}`, {
      headers: { "Add-Padding": "true", "User-Agent": "central-comercial-password-check" },
      signal: controle.signal,
    });
    if (!resposta.ok) return false;
    const corpo = await resposta.text();
    return corpo.split("\n").some((linha) => {
      const [suf, contagem] = linha.trim().split(":");
      return suf === sufixo && Number(contagem) > 0;
    });
  } catch {
    return false;
  } finally {
    clearTimeout(temporizador);
  }
};

export const validarNovaSenha = async (senha, contexto = {}, opcoes = {}) => {
  const local = validarSenhaLocal(senha, contexto);
  if (!local.valida) return local;
  if (configSenha().verificarVazamento && await senhaVazada(senha, opcoes)) {
    return { valida: false, mensagem: "Essa senha apareceu em vazamentos de dados conhecidos. Escolha outra." };
  }
  return { valida: true };
};
