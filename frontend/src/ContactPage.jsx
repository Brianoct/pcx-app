// Página pública de contacto del sitio principal. Desde aquí se llega a la
// página de convocatorias ("Trabaja con nosotros"). El número, las tiendas y el
// horario son los mismos del inicio: se cambian una sola vez, en Sitio web.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PublicNav from './PublicNav';
import TeamLink from './TeamLink';
import { apiRequest } from './apiClient';
import { DEFAULT_HOME } from './siteDefaults';

const WHATSAPP_MESSAGE = 'Hola PCX, quiero conocer sus productos de organización.';
const phoneText = (number) => (/^591\d{8}$/.test(number) ? `+591 ${number.slice(3, 6)} ${number.slice(6)}` : `+${number}`);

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
  return (
    <div className="public-page">
      <PublicNav />

      <main className="public-main">
        <p className="landing-eyebrow">Contacto</p>
        <h1 className="public-title">Hablemos</h1>
        <p className="landing-sub">
          Estamos en Cochabamba y Santa Cruz (Bolivia).
          Escríbenos y te respondemos en el día.
        </p>

        <div className="public-cards">
          <a
            className="public-card"
            href={`https://wa.me/${number}?text=${encodeURIComponent(WHATSAPP_MESSAGE)}`}
            target="_blank"
            rel="noreferrer"
          >
            <span className="public-card-icon">💬</span>
            <span className="public-card-title">WhatsApp</span>
            <span className="public-card-text">{phoneText(number)} — ventas y consultas</span>
          </a>

          {/* Llamada directa: funciona sin WhatsApp Web (en el celular abre el marcador). */}
          <a className="public-card" href={`tel:+${number}`}>
            <span className="public-card-icon">📞</span>
            <span className="public-card-title">Llamar</span>
            <span className="public-card-text">{phoneText(number)} — toca para llamar</span>
          </a>

          <div className="public-card">
            <span className="public-card-icon">🕗</span>
            <span className="public-card-title">Horario de atención</span>
            <span className="public-card-text public-card-lines">
              {hours.map((h, i) => (
                <span key={i}><strong>{h.days}:</strong> {h.hours}</span>
              ))}
            </span>
          </div>

          {stores.map((store, i) => (
            <a key={i} className="public-card" href={store.maps || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${store.address}, ${store.city}, Bolivia`)}`} target="_blank" rel="noopener noreferrer">
              <span className="public-card-icon">📍</span>
              <span className="public-card-title">{[store.kind, store.city].filter(Boolean).join(' · ')}</span>
              <span className="public-card-text">
                {store.address}
                <br />
                <span className="public-card-link">Cómo llegar en Google Maps →</span>
              </span>
            </a>
          ))}

          <Link className="public-card is-careers" to="/carreras">
            <span className="public-card-icon">🛠️</span>
            <span className="public-card-title">Trabaja con nosotros</span>
            <span className="public-card-text">
              Mira las convocatorias abiertas y súmate al equipo PCX →
            </span>
          </Link>
        </div>
      </main>

      <footer className="landing-footer">
        <span>PCX · Hecho en Bolivia</span>
        <span className="landing-footer-dot">·</span>
        <span>Cochabamba · Santa Cruz</span>
        <TeamLink className="landing-footer-login" before={<span className="landing-footer-dot">·</span>} />
      </footer>
    </div>
  );
}
