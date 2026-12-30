// Página pública de convocatorias ("Trabaja con nosotros"). El admin publica
// los puestos desde Admin → Usuarios → Convocatorias; postular es por WhatsApp.
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './apiClient';
import PublicPage from './PublicPage';
import { applyMessage, requirementLines } from './siteNav';

// Las postulaciones van directo al WhatsApp de Brian (no al de ventas).
const WHATSAPP_NUMBER = '59167405778';
const applyUrl = (posting) => `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(applyMessage(posting))}`;
// Quien busca trabajo no es un cliente: su toque no se manda a la publicidad.
const Apply = ({ posting = null, className, children }) => (
  <a className={className} data-tt-event="none" href={applyUrl(posting)} target="_blank" rel="noopener noreferrer">{children}</a>
);

const Posting = ({ posting }) => {
  const needs = requirementLines(posting.requirements);
  return (
    <article className="pg-card">
      <h3>{posting.title}</h3>
      <p className="pg-meta">{[posting.location, posting.employment_type, posting.area].filter(Boolean).join(' · ')}</p>
      {posting.description && <p className="pg-text">{posting.description}</p>}
      {needs.length > 0 && <><b>Requisitos</b><ul>{needs.map((line, i) => <li key={i}>{line}</li>)}</ul></>}
      <Apply posting={posting} className="so-btn is-red">Postular por WhatsApp</Apply>
    </article>
  );
};

export default function CareersPage() {
  const [postings, setPostings] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => apiRequest('/api/careers')
    .then((data) => { setPostings(Array.isArray(data?.postings) ? data.postings : []); setFailed(false); })
    .catch(() => setFailed(true)), []);
  useEffect(() => { load(); }, [load]);
  const open = postings || [];

  return (
    <PublicPage
      title="Trabaja con nosotros"
      intro="Fabricamos sistemas de organización en Bolivia y crecemos hacia Perú. Buscamos gente que quiera hacer las cosas bien."
      close={{ title: 'Conoce lo que hacemos', text: 'Tableros metálicos para ordenar talleres, casas y oficinas.', action: 'Ver los tableros' }}
    >
      <section className="so-below">
        <div className="so-wide">
          <h2>{open.length > 0 ? `${open.length} ${open.length === 1 ? 'convocatoria abierta' : 'convocatorias abiertas'}` : 'Convocatorias'}</h2>
          {failed && (
            <div className="pg-card" role="alert">
              <p>No se pudieron cargar las convocatorias. Revisa tu conexión.</p>
              <button type="button" className="so-btn is-line" onClick={load}>Intentar de nuevo</button>
            </div>
          )}
          {!failed && postings === null && <p className="so-hint">Cargando convocatorias…</p>}
          {!failed && postings !== null && open.length === 0 && (
            <div className="pg-card">
              <h3>Por ahora no hay puestos abiertos</h3>
              <p className="pg-text">Déjanos tus datos y te escribimos cuando se abra uno.</p>
              <Apply className="so-btn is-red">Dejar mis datos por WhatsApp</Apply>
            </div>
          )}
          {!failed && open.length > 0 && <div className="pg-cards is-wide">{open.map((posting) => <Posting key={posting.id} posting={posting} />)}</div>}
        </div>
      </section>
      {open.length > 0 && !failed && (
        <section className="so-below is-plain">
          <div className="so-wide">
            <h2>¿No ves un puesto para ti?</h2>
            <p className="pg-intro">Déjanos tus datos y te escribimos cuando se abra otro.</p>
            <Apply className="so-btn is-line pg-inline">Dejar mis datos por WhatsApp</Apply>
          </div>
        </section>
      )}
    </PublicPage>
  );
}
