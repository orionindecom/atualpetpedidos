import crypto from "node:crypto";
import { configSenha } from "../config/seguranca.js";

// Política de senhas alinhada ao NIST SP 800-63B e ao OWASP ASVS:
// tamanho mínimo, sem regras arbitrárias de composição, sem troca periódica,
// bloqueio de senhas comuns/contextuais e, opcionalmente, verificação de
// vazamento por k-anonimato (só os 5 primeiros caracteres do SHA-1 saem do servidor).

const SENHAS_COMUNS = new Set([
  "123456", "1234567", "12345678", "123456789", "1234567890", "12345678910", "0123456789",
  "1q2w3e4r", "1q2w3e4r5t", "qwerty", "qwerty123", "qwertyuiop", "asdfghjkl", "zxcvbnm",
  "password", "password1", "password123", "senha", "senha123", "senha1234", "senha12345",
  "minhasenha", "mudar123", "mudar@123", "trocar123", "admin", "admin123", "admin@123",
  "administrador", "abc123", "abc12345", "abcd1234", "iloveyou", "princesa", "brasil",
  "brasil123", "flamengo", "corinthians", "palmeiras", "saopaulo", "vasco", "gremio",
  "internacional", "cruzeiro", "atletico", "santos", "botafogo", "fluminense",
  "000000", "00000000", "111111", "11111111", "121212", "123123", "123123123", "654321",
  "666666", "696969", "777777", "888888", "987654321", "999999", "aaaaaa", "dragon",
  "monkey", "letmein", "welcome", "welcome1", "football", "baseball", "master", "sunshine",
  "superman", "batman", "starwars", "trustno1", "jesus", "deus", "deusefiel", "amor",
  "teamo", "familia", "felicidade", "estrela", "pokemon", "naruto", "q1w2e3r4", "a1b2c3d4",
  "passw0rd", "p@ssw0rd", "p@ssword", "senha@123", "senha@2024", "senha@2025", "senha@2026",
  "atualpet", "atualpet123", "atualpet@123", "atualpet2026", "central", "centralatualpet",
  "petshop", "petshop123", "cachorro", "gato", "pet123", "distribuidor", "comercial",
  "vendedor", "logistica", "marketing", "groomer", "natal2026", "natalpremiado",
]);

const normalizarComparacao = (valor) => String(valor || "")
  .normalize("NFKC")
  .toLowerCase()
  .replace(/\s+/g, "");

const somenteRepeticao = (senha) => /^(.)\1+$/.test(senha);
const sequenciaSimples = (senha) => {
  const sequencias = ["0123456789012345678901234567890", "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz", "qwertyuiopasdfghjklzxcvbnmqwertyuiop"];
  return sequencias.some((seq) => seq.includes(senha) || seq.split("").reverse().join("").includes(senha));
};

/**
 * Valida a senha localmente. `contexto` traz palavras que não podem compor a
 * senha (e-mail, nome). Retorna { valida, mensagem }.
 */
export const validarSenhaLocal = (senha, contexto = {}) => {
  const config = configSenha();
  if (typeof senha !== "string") return { valida: false, mensagem: "Informe uma senha." };
  // Comprimento em caracteres Unicode (NIST: espaços e Unicode são permitidos).
  const tamanho = [...senha].length;
  if (tamanho < config.tamanhoMinimo) {
    return { valida: false, mensagem: `Use pelo menos ${config.tamanhoMinimo} caracteres. Frases longas são fáceis de lembrar e difíceis de adivinhar.` };
  }
  if (tamanho > config.tamanhoMaximo) {
    return { valida: false, mensagem: `Use no máximo ${config.tamanhoMaximo} caracteres.` };
  }
  const normalizada = normalizarComparacao(senha);
  if (SENHAS_COMUNS.has(normalizada) || somenteRepeticao(normalizada) || sequenciaSimples(normalizada)) {
    return { valida: false, mensagem: "Essa senha é muito comum ou previsível. Escolha outra." };
  }
  const email = normalizarComparacao(contexto.email);
  const usuarioEmail = email.split("@")[0];
  const termos = [email, usuarioEmail, ...String(contexto.nome || "").split(/\s+/).map(normalizarComparacao)]
    .filter((termo) => termo && termo.length >= 4);
  if (termos.some((termo) => normalizada.includes(termo))) {
    return { valida: false, mensagem: "A senha não pode conter seu e-mail ou nome." };
  }
  return { valida: true };
};

// Consulta a API "Pwned Passwords" (k-anonimato). Falha de rede não bloqueia o usuário.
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

export const validarNovaSenha = async (senha, contexto = {}) => {
  const local = validarSenhaLocal(senha, contexto);
  if (!local.valida) return local;
  if (configSenha().verificarVazamento && await senhaVazada(senha)) {
    return { valida: false, mensagem: "Essa senha apareceu em vazamentos de dados conhecidos. Escolha outra." };
  }
  return { valida: true };
};
