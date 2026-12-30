// Pie de las páginas públicas: el mismo en todas.
import { Link } from 'react-router-dom';
import TeamLink from './TeamLink';
import { DEFAULT_HOME } from './siteDefaults';

export default function SiteFooter({ text = '' }) {
  return (
    <footer className="lp-footer">
      <span>{text || DEFAULT_HOME.footer.text}</span>
      <nav className="lp-footer-links" aria-label="Pie de página">
        <Link to="/">Inicio</Link>
        <Link to="/contacto">Contacto</Link>
        <Link to="/carreras">Trabaja con nosotros</Link>
        <a href="/privacidad/">Privacidad</a>
        <TeamLink className="lp-footer-login" />
      </nav>
    </footer>
  );
}
