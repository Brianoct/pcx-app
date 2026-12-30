// Página pública de contacto. El número, las tiendas, el horario y las
// preguntas son los mismos del inicio: se cambian una sola vez, en Sitio web.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PublicPage from './PublicPage';
import { apiRequest } from './apiClient';
import { DEFAULT_HOME } from './siteDefaults';
import { mapUrl, phoneText } from './siteNav';

const WHATSAPP_MESSAGE = 'Hola PCX, tengo una consulta.';

export default function ContactPage() {
  const [content, setContent] = useState(DEFAULT_HOME);
  useEffect(() => {
    let alive = true;
    apiRequest('/api/site/home')
      .then((data) => { if (alive && data?.content) setContent(data.content); })
      .catch(() => { /* se queda el contenido inicial */ });
    return () => { alive = false; };
  }, []);
  const number = String(content.whatsapp?.number || '').replace(/\D/g, '');
  const stores = ((content.sections || []).find((section) => section?.type === 'facts')?.stores?.items || []).filter((store) => store?.city);
  const hours = (Array.isArray(content.hours) ? content.hours : []).filter((row) => row?.days);
  const questions = (Array.isArray(content.info) ? content.info : []).filter((row) => row?.q && row?.a);
  return (
    <PublicPage
      title="Contacto" intro="Escríbenos y te respondemos en el día." footerText={content.footer?.text}
      close={{ title: '¿Ya sabes qué quieres?', text: 'Elige color y medida, mira el precio y envía tu pedido.', action: 'Ver tableros y precios' }}
    >
      <section className="so-below is-plain pg-first">
        <div className="so-wide">
          <div className="pg-actions">
            <a className="so-btn is-red is-big" href={`https://wa.me/${number}?text=${encodeURIComponent(WHATSAPP_MESSAGE)}`} target="_blank" rel="noopener noreferrer">Escribir por WhatsApp</a>
            <a className="so-btn is-line is-big" href={`tel:+${number}`}>Llamar al {phoneText(number)}</a>
          </div>
        </div>
      </section>

      <section className="so-below">
        <div className="so-wide">
          <h2>Visítanos</h2>
          <div className="pg-cards">
            {stores.map((store, i) => (
              <div className="pg-card" key={i}>
                <h3>{store.city}</h3>
                <p>{store.kind && <b>{store.kind}</b>}{store.address}</p>
                <a className="so-link" href={mapUrl(store)} target="_blank" rel="noopener noreferrer">Cómo llegar</a>
              </div>
            ))}
            {hours.length > 0 && (
              <div className="pg-card">
                <h3>Horario</h3>
                <dl>{hours.map((row, i) => <div key={i}><dt>{row.days}</dt><dd>{row.hours}</dd></div>)}</dl>
              </div>
            )}
          </div>
        </div>
      </section>

      {questions.length > 0 && (
        <section className="so-below is-plain">
          <div className="so-wide">
            <h2>Preguntas frecuentes</h2>
            <div className="pg-faq">
              {questions.map((row, i) => <details key={i}><summary>{row.q}</summary><p>{row.a}</p></details>)}
            </div>
          </div>
        </section>
      )}

      <section className="so-below">
        <div className="so-wide">
          <h2>¿Buscas trabajo?</h2>
          <p className="pg-intro">Mira las convocatorias abiertas o déjanos tus datos.</p>
          <Link className="so-btn is-line pg-inline" to="/carreras">Trabaja con nosotros</Link>
        </div>
      </section>
    </PublicPage>
  );
}
