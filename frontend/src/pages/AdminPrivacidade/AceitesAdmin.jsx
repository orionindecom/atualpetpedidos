import { useState } from "react";
import { apiMessage } from "../../utils/linkToken";
import { baixarArquivo, data, useCarregar } from "./comum";
import { Estado, Feedback } from "./ComumUi";
import styles from "../MinhaConta/Conta.module.css";

const SITUACOES = {
  pendente: "Pendentes (qualquer documento)",
  nunca_aceitou: "Nunca aceitaram",
  desatualizado: "Versão desatualizada",
  em_dia: "Em dia",
};

function AceitesAdmin() {
  const [filtros, setFiltros] = useState({ situacao: "pendente", tipo: "", busca: "", pagina: 1 });
  const consulta = new URLSearchParams(Object.entries(filtros).filter(([, valor]) => valor)).toString();
  const [estado] = useCarregar(`/admin/privacidade/aceites/usuarios?${consulta}`);
  const [feedback, setFeedback] = useState(null);
  const dados = estado.dados;

  const exportar = async () => {
    try {
      await baixarArquivo("/admin/privacidade/aceites/exportacao", `aceites-${new Date().toISOString().slice(0, 10)}.csv`);
      setFeedback({ type: "success", message: "Exportação gerada e registrada na auditoria." });
    } catch (error) {
      setFeedback({ type: "error", message: apiMessage(error, "Não foi possível exportar.") });
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="titulo-aceites">
      <header>
        <div><h2 id="titulo-aceites">Situação dos aceites</h2><p>Os aceites são registrados pelos próprios usuários. Não é possível criar, alterar ou excluir aceites.</p></div>
        <button type="button" className={styles.secondaryButton} onClick={exportar}>Exportar auditoria (CSV)</button>
      </header>
      <Feedback valor={feedback} />
      <div className={styles.filters}>
        <label>Situação
          <select value={filtros.situacao} onChange={(event) => setFiltros((a) => ({ ...a, situacao: event.target.value, pagina: 1 }))}>
            {Object.entries(SITUACOES).map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
          </select>
        </label>
        <label>Perfil
          <select value={filtros.tipo} onChange={(event) => setFiltros((a) => ({ ...a, tipo: event.target.value, pagina: 1 }))}>
            <option value="">Todos</option>
            {["admin", "comercial", "vendedor", "marketing", "logistica", "cliente", "groomer"].map((tipo) => <option key={tipo} value={tipo}>{tipo}</option>)}
          </select>
        </label>
        <label>Buscar<input type="search" maxLength={80} value={filtros.busca} onChange={(event) => setFiltros((a) => ({ ...a, busca: event.target.value, pagina: 1 }))} /></label>
      </div>
      <Estado estado={estado} vazio={dados && dados.usuarios.length === 0 ? "Nenhum usuário nesta situação." : ""} />
      {dados?.usuarios.length > 0 && (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Usuário</th><th scope="col">Perfil</th><th scope="col">Termos</th><th scope="col">Privacidade</th><th scope="col">Último acesso</th></tr></thead>
              <tbody>
                {dados.usuarios.map((usuario) => (
                  <tr key={usuario._id}>
                    <td><strong>{usuario.nomeResponsavel || usuario.nomeFantasia}</strong><br /><small>{usuario.email}</small></td>
                    <td>{usuario.tipo}</td>
                    <td>{usuario.aceitesVigentes?.termos_uso ? `v${usuario.aceitesVigentes.termos_uso.versao} · ${data(usuario.aceitesVigentes.termos_uso.em)}` : "—"}</td>
                    <td>{usuario.aceitesVigentes?.politica_privacidade ? `v${usuario.aceitesVigentes.politica_privacidade.versao} · ${data(usuario.aceitesVigentes.politica_privacidade.em)}` : "—"}</td>
                    <td>{data(usuario.ultimoLogin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.pager}>
            <span>{dados.total} usuário(s)</span>
            <div className={styles.actions}>
              <button type="button" className={styles.ghostButton} disabled={filtros.pagina <= 1} onClick={() => setFiltros((a) => ({ ...a, pagina: a.pagina - 1 }))}>Anterior</button>
              <button type="button" className={styles.ghostButton} disabled={filtros.pagina * dados.limite >= dados.total} onClick={() => setFiltros((a) => ({ ...a, pagina: a.pagina + 1 }))}>Próxima</button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

export default AceitesAdmin;
