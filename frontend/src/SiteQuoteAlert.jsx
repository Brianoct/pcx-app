import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './authContext';
import { apiRequest } from './apiClient';
import { canAccessPanel } from './roleAccess';
import { alertText, freshQuotes, loadSeen, saveSeen, unseenQuotes } from './siteQuoteAlert';

const POLL_MS = 45000;

// Aviso al vendedor cuando una cotización del sitio le fue asignada. Vive en
// el marco de la app: aparece en cualquier pantalla, con sonido y, si el
// navegador lo permite, una notificación cuando la pestaña no está a la vista.
// Solo funciona con la app abierta: no hay avisos con la app cerrada.
function SiteQuoteAlert({ access }) {
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const canQuote = canAccessPanel(access, 'cotizar');
  const [pending, setPending] = useState([]);
  const [seen, setSeen] = useState(() => loadSeen(user?.id));
  const [askPermission, setAskPermission] = useState(() => typeof Notification !== 'undefined' && Notification.permission === 'default');
  const previousIds = useRef(null);
  const audioCtx = useRef(null);

  const ding = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx.current) audioCtx.current = new Ctx();
      const ctx = audioCtx.current;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const now = ctx.currentTime;
      [[784, 0], [1046.5, 0.16], [1318.5, 0.32]].forEach(([freq, delay]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.exponentialRampToValueAtTime(0.3, now + delay + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.5);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + 0.55);
      });
    } catch { /* el sonido es un extra */ }
  };

  useEffect(() => {
    if (!token || !canQuote) return undefined;
    let stopped = false;
    const check = async () => {
      if (document.hidden && previousIds.current === null) return;
      try {
        const data = await apiRequest('/api/quotes/site-pending', { token });
        if (stopped || !Array.isArray(data)) return;
        const fresh = previousIds.current === null ? [] : freshQuotes(data, previousIds.current);
        previousIds.current = data.map((quote) => Number(quote.id));
        setPending(data);
        if (fresh.length > 0) {
          ding();
          if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try { new Notification('Nueva cotización del sitio', { body: alertText(fresh) }); } catch { /* extra */ }
          }
        }
      } catch { /* sin conexión: se reintenta en la próxima vuelta */ }
    };
    check();
    const timer = setInterval(check, POLL_MS);
    const onVisible = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, canQuote]);

  const markSeen = (quotes) => {
    const next = [...seen, ...quotes.map((quote) => Number(quote.id))];
    setSeen(next);
    saveSeen(user?.id, next);
  };

  const waiting = unseenQuotes(pending, seen);
  const onHistory = location.pathname === '/history';

  // En Historial ya están a la vista (fila resaltada): se dan por vistas.
  useEffect(() => {
    if (onHistory && waiting.length > 0) markSeen(waiting);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onHistory, waiting.length]);

  // Pestaña en segundo plano: el título lleva la cuenta.
  useEffect(() => {
    if (waiting.length === 0) return undefined;
    const base = document.title;
    document.title = `(${waiting.length}) 🌐 Cotización del sitio`;
    return () => { document.title = base; };
  }, [waiting.length]);

  if (!canQuote || waiting.length === 0 || onHistory) return null;

  const enableNotifications = () => {
    ding();
    setAskPermission(false);
    if (typeof Notification !== 'undefined') Notification.requestPermission().catch(() => {});
  };

  return (
    <div className="site-quote-alert" role="status" aria-live="polite">
      <span className="site-quote-alert-text">🌐 <strong>{alertText(waiting)}</strong></span>
      <span className="site-quote-alert-actions">
        <button type="button" className="site-quote-alert-go" onClick={() => { markSeen(waiting); navigate('/history'); }}>Ver en Historial</button>
        {askPermission && <button type="button" className="site-quote-alert-ghost" onClick={enableNotifications}>Activar avisos</button>}
        <button type="button" className="site-quote-alert-ghost" onClick={() => markSeen(waiting)} aria-label="Cerrar aviso">✕</button>
      </span>
    </div>
  );
}

export default SiteQuoteAlert;
