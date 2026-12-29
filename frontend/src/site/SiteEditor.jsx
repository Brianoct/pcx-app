import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import NavIcon from '../NavIcon';
import RowMenu from '../RowMenu';
import { useToast } from '../ui/toastContext';
import PartForm from './PartForm';
import { changedParts, partStatus, publishProblem, setPath, setSection, visibleParts } from './editorRules';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import './site.css';

// Editor de pcxind.com: a un lado las partes que el cliente ve, al otro el
// sitio de verdad con el borrador. Cada cambio se guarda solo como borrador;
// «Publicar» lo hace visible.
const ELSEWHERE = [
  { path: '/admin/catalogo', to: '/admin/catalogo?tab=productos', label: 'Productos, fotos y precios' },
  { path: '/combos', label: 'Combos' },
  { path: '/campanas', label: 'Campañas y descuentos' },
  { path: '/promos', label: 'Regalos y cupones' },
  { path: '/admin/equipo', to: '/admin/equipo?tab=convocatorias', label: 'Trabaja con nosotros' }
];
const when = (value) => (value ? new Date(value).toLocaleString('es-BO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/La_Paz' }) : '');
const WIDTHS = { phone: 390, desktop: 1280 };
const SAVE_WAIT = 1200;
const putDraft = (token, content) => apiRequest('/api/site/home/draft', { method: 'PUT', token, body: { content } });

function SitePreview({ content, at, device }) {
  const frame = useRef(null);
  const box = useRef(null);
  const [ready, setReady] = useState(false);
  const [late, setLate] = useState(false);
  const [size, setSize] = useState({ scale: 1, height: 600 });
  const width = WIDTHS[device];

  useEffect(() => {
    const onMessage = (event) => {
      if (event.origin === window.location.origin && event.source === frame.current?.contentWindow && event.data?.type === 'pcx-preview-ready') setReady(true);
    };
    window.addEventListener('message', onMessage);
    const timer = setTimeout(() => setLate(true), 10000);
    return () => { window.removeEventListener('message', onMessage); clearTimeout(timer); };
  }, []);
  const send = useCallback((message) => frame.current?.contentWindow?.postMessage(message, window.location.origin), []);
  useEffect(() => { if (ready) send({ type: 'pcx-draft', content }); }, [ready, content, send]);
  useEffect(() => { if (ready && at) send({ type: 'pcx-scroll', id: at }); }, [ready, at, device, send]);

  useEffect(() => {
    const measure = () => {
      if (!box.current?.clientWidth) return;
      const scale = Math.min(1, box.current.clientWidth / width);
      setSize({ scale, height: box.current.clientHeight / scale });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [width]);

  return (
    <div className="se-frame" ref={box}>
      {!ready && <p className="ad-loading">{late ? 'No se pudo cargar la vista previa. Lo que escribes se guarda igual.' : 'Cargando el sitio…'}</p>}
      <iframe ref={frame} title="Vista previa del sitio" src={`${window.location.pathname}#/vista-previa`} style={{ width, height: size.height, transform: `scale(${size.scale})`, marginLeft: `max(0px, calc((100% - ${width * size.scale}px) / 2))` }} />
    </div>
  );
}

export default function SiteEditor({ token, canOpen }) {
  const toast = useToast();
  const [draft, setDraft] = useState(null);
  const [meta, setMeta] = useState({});
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState(false);
  const [savedText, setSavedText] = useState('');
  const [busy, setBusy] = useState(false);
  const [openKey, setOpenKey] = useState('');
  const [view, setView] = useState('edit'); // en el celular: edit | preview
  const [device, setDevice] = useState('phone');
  const latest = useRef({ draft: null, saved: '' });
  const sending = useRef(Promise.resolve());

  const adopt = useCallback((data) => {
    const text = JSON.stringify(data.draft);
    latest.current = { draft: data.draft, saved: text };
    setSavedText(text);
    setDraft(data.draft);
    setMeta(data);
    setSaveError(false);
  }, []);
  useEffect(() => {
    let active = true;
    apiRequest('/api/site/home/editor', { token })
      .then((data) => active && adopt(data))
      .catch((err) => active && setError(err.message || 'No se pudo cargar el editor'));
    return () => { active = false; };
  }, [token, adopt]);

  useEffect(() => { if (draft) latest.current.draft = draft; }, [draft]);
  const text = draft ? JSON.stringify(draft) : '';
  const pending = Boolean(draft) && text !== savedText;

  // Se guarda solo, un momento después del último cambio y en orden.
  useEffect(() => {
    if (!pending) return undefined;
    const content = draft;
    const timer = setTimeout(() => {
      sending.current = sending.current.then(() => putDraft(token, content)).then((data) => {
        latest.current.saved = text;
        setSavedText(text);
        setSaveError(false);
        setMeta((prev) => ({ ...prev, updated_by_name: data.updated_by_name }));
      }).catch(() => setSaveError(true));
    }, SAVE_WAIT);
    return () => clearTimeout(timer);
  }, [pending, draft, text, token]);

  // Al salir de la página antes de ese momento, lo escrito se guarda igual.
  useEffect(() => {
    const unsaved = () => latest.current.draft && JSON.stringify(latest.current.draft) !== latest.current.saved;
    const onLeave = (event) => { if (unsaved()) event.preventDefault(); };
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('beforeunload', onLeave);
      if (!unsaved()) return;
      const content = latest.current.draft;
      sending.current.then(() => putDraft(token, content)).catch(() => toast.error('No se guardó tu último cambio en Sitio web.'));
    };
  }, [token, toast]);

  if (!draft) return <div className="ad-shell"><p className="ad-loading">{error || 'Cargando el sitio…'}</p></div>;

  const live = meta.published || meta.defaults;
  const changed = changedParts(draft, live);
  const isChanged = (key) => changed.some((part) => part.key === key);
  const parts = visibleParts();
  const part = parts.find((item) => item.key === openKey);
  const set = (path, value) => setDraft((prev) => setPath(prev, path, value));
  const setIn = (type, path, value) => setDraft((prev) => setSection(prev, type, path, value));
  const openPart = (key) => { setOpenKey(key); setView('edit'); };

  const run = async (action, done) => {
    setBusy(true);
    try {
      await sending.current;
      const data = await action();
      adopt({ ...data, defaults: meta.defaults });
      toast.success(done);
    } catch (err) {
      toast.error(err.message || 'No se pudo completar');
    } finally {
      setBusy(false);
    }
  };
  const publish = () => {
    const problem = publishProblem(draft);
    if (problem) { openPart(problem.key); toast.error(problem.text); return; }
    if (!window.confirm(`¿Publicar en pcxind.com?\n\nCambia: ${changed.map((item) => item.label).join(', ')}.`)) return;
    run(() => apiRequest('/api/site/home/publish', { method: 'POST', token, body: { content: draft } }), 'Publicado. Los clientes lo ven en un minuto.');
  };
  const discard = () => {
    if (!window.confirm('¿Descartar los cambios sin publicar? El borrador vuelve a lo que está en el sitio.')) return;
    run(() => apiRequest(`/api/site/home/${meta.published ? 'discard' : 'reset'}`, { method: 'POST', token }), 'Cambios descartados');
  };

  const saving = saveError ? 'No se pudo guardar el borrador. Se intenta de nuevo con tu próximo cambio.' : pending ? 'Guardando borrador…' : '';
  const history = [meta.published_at ? `Publicado el ${when(meta.published_at)}` : 'Con el contenido inicial', meta.updated_by_name && `último cambio de ${meta.updated_by_name}`].filter(Boolean).join(' · ');
  return (
    <div className={`se is-${view}`}>
      <div className="se-bar">
        <div className="se-state" role="status">
          <strong>{changed.length === 0 ? 'Todo publicado' : `${changed.length} ${changed.length === 1 ? 'parte' : 'partes'} sin publicar`}</strong>
          <small className={saveError ? 'is-bad' : ''}>{saving || history}</small>
        </div>
        <div className="seg se-view" role="group" aria-label="Qué ver">
          <button type="button" aria-pressed={view === 'edit'} onClick={() => setView('edit')}>Editar</button>
          <button type="button" aria-pressed={view === 'preview'} onClick={() => { setDevice('phone'); setView('preview'); }}>Vista previa</button>
        </div>
        <RowMenu label="Más opciones del sitio" items={[
          { key: 'open', icon: '↗', label: 'Abrir pcxind.com', onClick: () => window.open('https://www.pcxind.com/', '_blank', 'noopener') },
          { key: 'discard', icon: '↺', label: 'Descartar cambios', disabled: changed.length === 0 || busy, danger: true, onClick: discard }
        ]} />
        <button type="button" className="btn btn-primary ad-add" disabled={busy || changed.length === 0} onClick={publish}>Publicar</button>
      </div>

      <div className="se-body">
        <div className="se-edit">
          {part ? (
            <section key={part.key} aria-label={part.label}>
              <button type="button" className="se-back" onClick={() => setOpenKey('')}><span className="crm-back-arrow"><NavIcon name="chevron" size={18} /></span>{part.label}</button>
              <div className="ad-form se-form"><PartForm part={part} content={draft} set={set} setIn={setIn} token={token} /></div>
            </section>
          ) : (
            <>
              <ul className="ad-list">
                {parts.map((item) => {
                  const status = partStatus(draft, item.key);
                  return (
                    <li key={item.key}>
                      <button type="button" className="ad-row se-row" onClick={() => openPart(item.key)}>
                        <span className={`ad-name ${status.off ? 'is-off' : ''}`}><strong>{item.label}</strong><small>{status.text}</small></span>
                        {isChanged(item.key) && <span className="ad-tags"><em className="is-warn">Sin publicar</em></span>}
                        <NavIcon name="chevron" size={16} />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {ELSEWHERE.some((item) => canOpen(item.path)) && (
                <div className="se-else">
                  <h4>El sitio también usa</h4>
                  {ELSEWHERE.filter((item) => canOpen(item.path)).map((item) => <Link key={item.path} to={item.to || item.path}>{item.label}</Link>)}
                </div>
              )}
            </>
          )}
        </div>
        <div className="se-preview">
          <div className="seg se-device" role="group" aria-label="Pantalla">
            <button type="button" aria-pressed={device === 'phone'} onClick={() => setDevice('phone')}>Celular</button>
            <button type="button" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}>Computadora</button>
          </div>
          <SitePreview content={draft} at={part?.at || ''} device={device} />
        </div>
      </div>
    </div>
  );
}
