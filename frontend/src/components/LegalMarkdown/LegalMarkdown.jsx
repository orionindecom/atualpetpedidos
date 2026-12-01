import { Fragment } from "react";
import styles from "./LegalMarkdown.module.css";

// Renderizador mínimo e seguro do Markdown usado nos documentos legais.
// Gera elementos React (nunca HTML bruto): títulos, parágrafos, listas,
// tabelas, citações, negrito, código e links http(s)/relativos.

const linkSeguro = (href) => /^(https?:\/\/|\/(?!\/)|mailto:)/i.test(href);

const renderInline = (texto, chave = "i") => {
  const partes = [];
  const regex = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s)|]+))/g;
  let ultimo = 0;
  let correspondencia;
  let indice = 0;
  while ((correspondencia = regex.exec(texto)) !== null) {
    if (correspondencia.index > ultimo) partes.push(texto.slice(ultimo, correspondencia.index));
    const id = `${chave}-${indice += 1}`;
    if (correspondencia[2]) partes.push(<strong key={id}>{correspondencia[2]}</strong>);
    else if (correspondencia[3]) {
      const conteudo = correspondencia[3];
      partes.push(/^\[\[PENDENTE/i.test(conteudo)
        ? <mark key={id} className={styles.pendente}>{conteudo}</mark>
        : <code key={id}>{conteudo}</code>);
    } else if (correspondencia[4]) {
      const href = correspondencia[5];
      partes.push(linkSeguro(href)
        ? <a key={id} href={href} target={href.startsWith("/") ? undefined : "_blank"} rel="noopener noreferrer">{correspondencia[4]}</a>
        : correspondencia[4]);
    } else if (correspondencia[6]) {
      // Pontuação final ("...com.br.") fica fora do link.
      const [, url, pontuacao] = /^(.*?)([.,;:!?]*)$/.exec(correspondencia[6]);
      partes.push(<a key={id} href={url} target="_blank" rel="noopener noreferrer">{url}</a>);
      if (pontuacao) partes.push(pontuacao);
    }
    ultimo = regex.lastIndex;
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo));
  // Destaca marcações de pendência fora de código.
  return partes.flatMap((parte, i) => {
    if (typeof parte !== "string" || !parte.includes("[[PENDENTE")) return [parte];
    return parte.split(/(\[\[PENDENTE[^\]]*\]\])/g).map((trecho, j) => (
      trecho.startsWith("[[PENDENTE") ? <mark key={`${chave}-p${i}-${j}`} className={styles.pendente}>{trecho}</mark> : trecho
    ));
  });
};

const celulas = (linha) => linha.trim().replace(/^\||\|$/g, "").split("|").map((celula) => celula.trim());

const parseMarkdown = (markdown) => {
  const linhas = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
  const blocos = [];
  let i = 0;
  while (i < linhas.length) {
    const linha = linhas[i];
    if (!linha.trim()) { i += 1; continue; }
    const titulo = /^(#{1,4})\s+(.*)$/.exec(linha);
    if (titulo) { blocos.push({ tipo: "titulo", nivel: titulo[1].length, texto: titulo[2] }); i += 1; continue; }
    if (linha.startsWith(">")) {
      const itens = [];
      while (i < linhas.length && linhas[i].startsWith(">")) { itens.push(linhas[i].replace(/^>\s?/, "")); i += 1; }
      blocos.push({ tipo: "citacao", texto: itens.join(" ") });
      continue;
    }
    if (linha.trim().startsWith("|") && linhas[i + 1] && /^\s*\|?\s*:?-{2,}/.test(linhas[i + 1])) {
      const cabecalho = celulas(linha);
      i += 2;
      const corpo = [];
      while (i < linhas.length && linhas[i].trim().startsWith("|")) { corpo.push(celulas(linhas[i])); i += 1; }
      blocos.push({ tipo: "tabela", cabecalho, corpo });
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(linha)) {
      const ordenada = /^\s*\d+\./.test(linha);
      const itens = [];
      while (i < linhas.length && /^\s*([-*]|\d+\.)\s+/.test(linhas[i])) { itens.push(linhas[i].replace(/^\s*([-*]|\d+\.)\s+/, "")); i += 1; }
      blocos.push({ tipo: "lista", ordenada, itens });
      continue;
    }
    const paragrafo = [];
    while (i < linhas.length && linhas[i].trim() && !/^(#{1,4}\s|>|\s*([-*]|\d+\.)\s+|\s*\|)/.test(linhas[i])) { paragrafo.push(linhas[i].trim()); i += 1; }
    if (paragrafo.length) blocos.push({ tipo: "paragrafo", texto: paragrafo.join(" ") });
    else i += 1;
  }
  return blocos;
};

function LegalMarkdown({ conteudo, ocultarTituloPrincipal = false }) {
  const blocos = parseMarkdown(conteudo);
  return (
    <div className={styles.documento}>
      {blocos.map((bloco, indice) => {
        const chave = `b${indice}`;
        if (bloco.tipo === "titulo") {
          if (bloco.nivel === 1 && ocultarTituloPrincipal) return null;
          const Tag = `h${Math.min(bloco.nivel + 1, 5)}`;
          return <Tag key={chave}>{renderInline(bloco.texto, chave)}</Tag>;
        }
        if (bloco.tipo === "citacao") return <blockquote key={chave}>{renderInline(bloco.texto, chave)}</blockquote>;
        if (bloco.tipo === "lista") {
          const Tag = bloco.ordenada ? "ol" : "ul";
          return <Tag key={chave}>{bloco.itens.map((item, j) => <li key={`${chave}-${j}`}>{renderInline(item, `${chave}-${j}`)}</li>)}</Tag>;
        }
        if (bloco.tipo === "tabela") {
          return (
            <div key={chave} className={styles.tabelaRolagem} tabIndex={0} role="region" aria-label="Tabela">
              <table>
                <thead><tr>{bloco.cabecalho.map((c, j) => <th key={j} scope="col">{renderInline(c, `${chave}-h${j}`)}</th>)}</tr></thead>
                <tbody>{bloco.corpo.map((linha, j) => <tr key={j}>{linha.map((c, k) => <td key={k}>{renderInline(c, `${chave}-${j}-${k}`)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        return <p key={chave}><Fragment>{renderInline(bloco.texto, chave)}</Fragment></p>;
      })}
    </div>
  );
}

export default LegalMarkdown;
