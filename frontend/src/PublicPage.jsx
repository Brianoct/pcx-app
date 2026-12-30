// Marco de las páginas públicas que no son el inicio: el menú completo del
// sitio, cómo volver arriba y abajo, y siempre abre desde el principio.
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import PublicNav from './PublicNav';
import SiteFooter from './SiteFooter';
import { PAGE_NAV } from './siteNav';
import './shop/shop.css';

export default function PublicPage({ title, intro, footerText = '', close, children }) {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="lp is-shop is-page">
      <PublicNav dark links={PAGE_NAV} home="Ver tableros" />
      <main>
        <section className="so-below is-plain pg-head">
          <div className="so-wide">
            <Link className="so-link pg-back" to="/">Volver al inicio</Link>
            <h1>{title}</h1>
            <p className="pg-intro">{intro}</p>
          </div>
        </section>
        {children}
        <section className="so-stores pg-close">
          <div className="so-wide">
            <h2>{close.title}</h2>
            <p>{close.text}</p>
            <Link className="so-btn is-red" to="/">{close.action}</Link>
          </div>
        </section>
      </main>
      <SiteFooter text={footerText} />
    </div>
  );
}
