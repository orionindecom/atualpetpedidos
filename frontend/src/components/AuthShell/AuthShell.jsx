import { Link } from "react-router-dom";
import logo from "../../assets/logo-atualpet-white.png";
import AuthInstitutionalArt from "../AuthInstitutionalArt/AuthInstitutionalArt";
import AuthMascots from "../AuthMascots/AuthMascots";
import mascotStyles from "../AuthMascots/AuthMascots.module.css";
import loginStyles from "../../pages/Login/Login.module.css";
import styles from "./AuthShell.module.css";

// Moldura das telas públicas de acesso (login, recuperação, confirmações),
// com a mesma identidade visual da tela de login.
function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className={loginStyles.page}>
      <AuthInstitutionalArt />
      <section className={loginStyles.loginArea}>
        <div className={loginStyles.mobileIntro}>
          <img src={logo} alt="AtualPet" />
          <strong>AtualPet</strong>
          <span>Central Comercial</span>
        </div>
        <div className={`${mascotStyles.visual} ${loginStyles.formVisual}`}>
          <AuthMascots />
          <div className={loginStyles.card}>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
            {children}
            <div className={loginStyles.footer}>
              {footer || <Link to="/login">Voltar para o login</Link>}
            </div>
            <nav className={styles.legalLinks} aria-label="Documentos e privacidade">
              <Link to="/termos-de-uso">Termos de Uso</Link>
              <Link to="/politica-de-privacidade">Privacidade</Link>
              <Link to="/privacidade">Seus dados (LGPD)</Link>
            </nav>
          </div>
        </div>
      </section>
    </div>
  );
}

export default AuthShell;
