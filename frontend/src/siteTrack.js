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

// Un navegador manejado por un programa lo declara con esta marca. No se cuenta.
export const isAutomated = (nav = typeof navigator !== 'undefined' ? navigator : {}) => nav?.webdriver === true;

// Señal de que hay una persona: tocó, deslizó o escribió, o tuvo la página a
// la vista unos segundos. La mayoría de los programas automáticos abren la
// página y se van sin nada de eso. Es un filtro suave a propósito: quien se
// queda a leer sin tocar nada igual cuenta.
export const HUMAN_WAIT_MS = 5000;
const HUMAN_EVENTS = ['pointerdown', 'touchstart', 'keydown', 'scroll', 'wheel'];
export const createHumanGate = ({ target = window, doc = document, waitMs = HUMAN_WAIT_MS, setTimer = setTimeout } = {}) => {
  let human = false;
  const waiting = [];
  const confirm = () => {
    if (human) return;
    human = true;
    HUMAN_EVENTS.forEach((name) => target.removeEventListener(name, confirm));
    doc.removeEventListener('visibilitychange', onVisible);
    waiting.splice(0).forEach((fn) => fn());
  };
  function onVisible() { if (timedOut && doc.visibilityState === 'visible') confirm(); }
  let timedOut = false;
  HUMAN_EVENTS.forEach((name) => target.addEventListener(name, confirm, { passive: true, capture: true }));
  doc.addEventListener('visibilitychange', onVisible);
  // Pasado el tiempo cuenta solo si la página está a la vista; si está en
  // segundo plano, cuenta cuando la persona vuelva a ella.
  setTimer(() => { timedOut = true; if (doc.visibilityState === 'visible') confirm(); }, waitMs);
  return { confirm, isHuman: () => human, whenHuman: (fn) => { if (human) fn(); else waiting.push(fn); } };
};
let gate = null;
const humanGate = () => { if (!gate) gate = createHumanGate(); return gate; };

const readSession = () => {
  try {
    if (isAutomated()) return null;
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

// Hechos que la página anota sin que nadie toque nada.
export const PASSIVE_EVENTS = ['visit', 'order_start'];

const send = (event, data, once) => {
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

// `once`: el hecho se manda una sola vez por visita (p. ej. "visit").
export const track = (event, data = {}, { once = false } = {}) => {
  if (typeof window === 'undefined') return;
  const state = readSession();
  if (!state) return;
  // El origen de la visita se fija ahora, aunque la visita se cuente después.
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.session)); } catch { return; }
  // La visita, y haber llegado a «Arma tu pedido» (que se anota sola cuando
  // esa parte entra en pantalla), se cuentan cuando hay señal de una persona.
  // Los demás hechos nacen de un toque, así que ya lo son: confirman, y salen
  // después de la visita.
  if (PASSIVE_EVENTS.includes(event)) { humanGate().whenHuman(() => send(event, data, once)); return; }
  humanGate().confirm();
  send(event, data, once);
};
