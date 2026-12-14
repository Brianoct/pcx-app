// Cuenta visitas al sitio público para Estadísticas (Visitantes del sitio).
// El visitante es anónimo: un ID al azar en su navegador, sin datos
// personales. No cuenta al equipo (quien tiene sesión en la app) ni la vista
// previa del editor. Si el navegador bloquea el almacenamiento, no cuenta.
import { API_BASE } from './apiClient';

const VISITOR_KEY = 'pcx_visitor';
const SESSION_KEY = 'pcx_visit';

const randomId = () => {
  try { return crypto.randomUUID(); } catch { return `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`; }
};

// De dónde llegó: primero las marcas del anuncio, después el sitio de origen.
export const detectSource = (search = '', referrer = '') => {
  const params = new URLSearchParams(search);
  const tagged = String(params.get('utm_source') || '').toLowerCase();
  const text = `${tagged} ${String(referrer || '').toLowerCase()}`;
  if (params.get('ttclid') || /tiktok/.test(text)) return 'tiktok';
  if (/instagram|\big\b/.test(text)) return 'instagram';
  if (params.get('fbclid') || /facebook|fb\.|\bfb\b|meta/.test(text)) return 'facebook';
  if (params.get('gclid') || /google/.test(text)) return 'google';
  if (/whatsapp|wa\.me/.test(text)) return 'whatsapp';
  if (tagged || (referrer && !/pcxind\.com/.test(referrer))) return 'otro';
  return 'directo';
};

const readSession = () => {
  try {
    if (localStorage.getItem('token')) return null; // equipo PCX
    let visitor = localStorage.getItem(VISITOR_KEY);
    if (!visitor) { visitor = randomId(); localStorage.setItem(VISITOR_KEY, visitor); }
    let session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    if (!session) {
      const params = new URLSearchParams(window.location.search);
      session = {
        source: detectSource(window.location.search, document.referrer),
        campaign: String(params.get('utm_campaign') || '').slice(0, 80),
        device: window.matchMedia('(max-width: 820px)').matches ? 'celular' : 'computadora',
        sent: {}
      };
    }
    return { visitor, session };
  } catch { return null; }
};

// `once`: el hecho se manda una sola vez por visita (p. ej. "visit").
export const track = (event, data = {}, { once = false } = {}) => {
  if (typeof window === 'undefined') return;
  const state = readSession();
  if (!state) return;
  const { visitor, session } = state;
  if (once && session.sent[event]) return;
  session.sent[event] = true;
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { return; }
  fetch(`${API_BASE}/api/site/track`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visitor, event, source: session.source, campaign: session.campaign, device: session.device, ...data }),
    keepalive: true
  }).catch(() => { /* contar visitas nunca molesta al visitante */ });
};
