// Reglas de Clientes: etapas, vistas, filtros, seguimiento y enlaces. Sin
// React, para poder probarlas.
import { ORIGENES, USOS, origenLabel, usoLabel } from './segmentacion';
import { phoneDigits } from './quoteSearch';

export const STAGES = [
  { key: 'contactado', label: 'Contactado' },
  { key: 'cotizado', label: 'Cotizado' },
  { key: 'negociando', label: 'Negociando' },
  { key: 'cliente', label: 'Cliente PCX' },
  { key: 'inactivo', label: 'Inactivo' },
  { key: 'perdido', label: 'Perdido' }
];
export const stageLabel = (key) => (STAGES.find((s) => s.key === key) || STAGES[0]).label;
export const LOST_REASONS = ['Precio', 'Sin respuesta', 'Compró a la competencia', 'Ya no necesita', 'Otro'];
export const LINE_LABEL = { acero: 'Acero', armonia: 'Armonía' };

export const formatBs = (value) => `${Math.round(Number(value || 0)).toLocaleString('es-BO')} Bs`;

// ── Vistas y filtros ────────────────────────────────────────────────────────
// Cada vista es un filtro del servidor ya elegido.
export const VIEWS = [
  { key: 'todos', label: 'Todos', params: {}, count: (s) => s.total },
  { key: 'hoy', label: 'Seguimiento', params: { due: '1' }, count: (s, due) => due, writeOnly: true },
  { key: 'reactivar', label: 'Para reactivar', params: { recency: '60plus' }, count: (s) => s.reactivar },
  { key: 'acero', label: 'Compró Acero', params: { line: 'acero' }, count: (s) => s.acero },
  { key: 'armonia', label: 'Compró Armonía', params: { line: 'armonia' }, count: (s) => s.armonia },
  { key: 'sugerido', label: 'Segmento por confirmar', params: { segmento: 'sugerido' }, count: (s) => s.segmento_sugeridos, writeOnly: true, hideEmpty: true }
];
export const viewsFor = ({ summary, due = 0, readOnly = false, current = 'todos' }) => VIEWS
  .map((view) => ({ key: view.key, label: view.label, writeOnly: view.writeOnly, hideEmpty: view.hideEmpty, count: summary ? Number(view.count(summary, due) || 0) : null }))
  .filter((view) => !(readOnly && view.writeOnly) && !(view.hideEmpty && !view.count && view.key !== current));

export const NO_FILTERS = { stage: '', line: '', recency: '', segmento: '', origen: '', city: '' };
export const LINE_OPTIONS = [
  { key: '', label: 'Todas' }, { key: 'acero', label: 'Acero' }, { key: 'armonia', label: 'Armonía' },
  { key: 'both', label: 'Las dos líneas' }, { key: 'none', label: 'Todavía no compró' }
];
export const RECENCY_OPTIONS = [
  { key: '', label: 'Cualquiera' }, { key: '30', label: 'Últimos 30 días' }, { key: '90', label: 'Últimos 90 días' },
  { key: '60plus', label: 'Hace más de 60 días' }
];
const labelIn = (options, key) => (options.find((o) => o.key === key) || {}).label || key;

export const customerParams = ({ view = 'todos', filters = NO_FILTERS, search = '' }) => {
  const params = {};
  if (search.trim()) params.search = search.trim();
  Object.entries(filters).forEach(([key, value]) => { if (String(value || '').trim()) params[key] = String(value).trim(); });
  return { ...params, ...((VIEWS.find((v) => v.key === view) || VIEWS[0]).params) };
};

// Un filtro que la vista ya fija la reemplaza: se vuelve a «Todos» para que la
// lista muestre lo que dice el filtro.
export const setFilter = (state, key, value) => {
  const fixed = (VIEWS.find((v) => v.key === state.view) || VIEWS[0]).params;
  return { view: value && fixed[key] ? 'todos' : state.view, filters: { ...state.filters, [key]: value } };
};
// Al elegir una vista se quita el filtro que esa vista ya trae.
export const setView = (state, view) => {
  const fixed = (VIEWS.find((v) => v.key === view) || VIEWS[0]).params;
  const filters = { ...state.filters };
  Object.keys(fixed).forEach((key) => { if (key in filters) filters[key] = ''; });
  return { view, filters };
};

export const filterChips = (filters) => [
  filters.stage && { key: 'stage', label: stageLabel(filters.stage) },
  filters.line && { key: 'line', label: `Compró: ${labelIn(LINE_OPTIONS, filters.line)}` },
  filters.recency && { key: 'recency', label: `Última compra: ${labelIn(RECENCY_OPTIONS, filters.recency)}` },
  filters.segmento && { key: 'segmento', label: filters.segmento === 'none' ? 'Segmento sin dato' : usoLabel(filters.segmento) },
  filters.origen && { key: 'origen', label: filters.origen === 'none' ? 'Origen sin dato' : `Llegó por ${origenLabel(filters.origen)}` },
  filters.city.trim() && { key: 'city', label: filters.city.trim() }
].filter(Boolean);

const withCount = (label, count) => (count ? `${label} (${count})` : label);
export const segmentoOptions = (summary) => [{ key: '', label: 'Todos' }, ...USOS, { key: 'none', label: withCount('Sin dato', summary?.sin_segmento) }];
export const origenOptions = (summary) => [{ key: '', label: 'Todos' }, ...ORIGENES, { key: 'none', label: withCount('Sin dato', summary?.sin_origen) }];

// ── Fechas (día de Bolivia, AAAA-MM-DD) ─────────────────────────────────────
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit' });
export const boliviaDay = (value = Date.now()) => dayFormat.format(new Date(value));
export const addDays = (day, days) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const dayGap = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
export const shortDay = (day) => {
  const [y, m, d] = String(day || '').slice(0, 10).split('-').map(Number);
  if (!d) return '';
  return `${d} ${MONTHS[m - 1]}${y === new Date().getFullYear() ? '' : ` ${y}`}`;
};
export const agoLabel = (value, today = boliviaDay()) => {
  if (!value) return '';
  const day = boliviaDay(value);
  const days = dayGap(day, today);
  if (days <= 0) return 'hoy';
  if (days === 1) return 'ayer';
  return days < 60 ? `hace ${days} días` : shortDay(day);
};

export const followUpPresets = (today = boliviaDay()) => [
  { key: 'manana', label: 'Mañana', day: addDays(today, 1) },
  { key: 'tres', label: 'En 3 días', day: addDays(today, 3) },
  { key: 'semana', label: 'En 1 semana', day: addDays(today, 7) },
  { key: 'mes', label: 'En 1 mes', day: addDays(today, 30) }
];
export const isDue = (day, today = boliviaDay()) => Boolean(day) && String(day).slice(0, 10) <= today;
export const followUpInfo = (day, today = boliviaDay()) => {
  if (!day) return { kind: 'none', label: 'Agendar' };
  const key = String(day).slice(0, 10);
  const gap = dayGap(today, key);
  if (gap === 0) return { kind: 'today', label: 'Hoy' };
  if (gap === 1) return { kind: 'next', label: 'Mañana' };
  return { kind: gap < 0 ? 'late' : 'next', label: gap < 0 ? `Atrasado, ${shortDay(key)}` : shortDay(key) };
};

// ── Orden ───────────────────────────────────────────────────────────────────
export const SORTS = [
  { key: 'compra', label: 'Última compra' }, { key: 'gasto', label: 'Más comprado' },
  { key: 'seguimiento', label: 'Seguimiento más antiguo' }, { key: 'nombre', label: 'Nombre' }
];
const text = (value) => String(value || '');
export const sortCustomers = (customers, sort) => {
  const list = [...customers];
  if (sort === 'gasto') return list.sort((a, b) => Number(b.total_spent || 0) - Number(a.total_spent || 0));
  if (sort === 'nombre') return list.sort((a, b) => text(a.name).localeCompare(text(b.name), 'es'));
  if (sort === 'seguimiento') return list.sort((a, b) => (text(a.follow_up_at) || '9999').localeCompare(text(b.follow_up_at) || '9999'));
  return list.sort((a, b) => text(b.last_paid_at).localeCompare(text(a.last_paid_at)) || Number(b.total_spent || 0) - Number(a.total_spent || 0));
};

// ── Enlaces ─────────────────────────────────────────────────────────────────
// Un celular de Bolivia guardado sin código necesita el 591 para abrir su chat.
export const waLink = (phone) => {
  const digits = text(phone).replace(/\D/g, '');
  if (digits.length < 7) return '';
  return `https://wa.me/${digits.length === 8 ? `591${digits}` : digits}`;
};
// Celular para guardar o cotizar: sin el 591, como los escribe el equipo.
export const localPhone = phoneDigits;

// Abre Cotizar con el cliente ya cargado.
export const startQuote = (prefill) => {
  try { sessionStorage.setItem('pcx.quotePrefill', JSON.stringify(prefill)); } catch { /* sin storage: Cotizar abre vacío */ }
  window.location.hash = '#/cotizar';
};
