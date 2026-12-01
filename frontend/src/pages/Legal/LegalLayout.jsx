import { Link } from "react-router-dom";
import logo from "../../assets/logo-atualpet-oficial.webp";
import styles from "./Legal.module.css";
import { getAuthSession } from "../../utils/authSession";

// Moldura das páginas públicas de documentos e privacidade (acessíveis sem login).
const LINKS_LEGAIS = [
  { to: "/termos-de-uso", label: "Termos de Uso" },
  { to: "/politica-de-privacidade", label: "Política de Privacidade" },
  { to: "/politica-de-cookies", label: "Política de Cookies" },
  { to: "/privacidade", label: "Privacidade e seus dados" },
];

function LegalLayout({ eyebrow, title, description, children, aside }) {
  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <Link to="/" className={styles.brand} aria-label="Ir para a Central Comercial Atual Pet">
          <img src={logo} alt="Atual Pet" width="96" height="66" />
          <span>Central Comercial</span>
        </Link>
        {getAuthSession()
          ? <Link to="/" className={styles.loginLink}>Voltar à Central</Link>
          : <Link to="/login" className={styles.loginLink}>Entrar</Link>}
      </header>
      <main className={styles.main}>
        <div className={styles.heading}>
          {eyebrow && <span>{eyebrow}</span>}
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        <div className={aside ? styles.withAside : undefined}>
          <article className={styles.content}>{children}</article>
          {aside && <aside className={styles.aside}>{aside}</aside>}
        </div>
      </main>
      <footer className={styles.footer}>
        <nav aria-label="Documentos legais">
          {LINKS_LEGAIS.map((link) => <Link key={link.to} to={link.to}>{link.label}</Link>)}
        </nav>
        <small>Central Comercial Atual Pet</small>
      </footer>
    </div>
  );
}

export default LegalLayout;
