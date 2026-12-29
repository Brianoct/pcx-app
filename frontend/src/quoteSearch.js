// Búsqueda de cotizaciones y pedidos, una sola regla para Historial y Pedidos.
// `scope` dice en qué buscar: 'all' (todo), 'id' (N.º), 'name' (cliente) o
// 'phone' (teléfono). En 'all' un número encuentra la cotización con ese N.º
// exacto y también los celulares que lo contienen; rankQuoteSearch pone la
// del N.º exacto primero.
export const SEARCH_SCOPES = [
  { key: 'all', label: 'Todo', placeholder: 'Buscar por cliente, teléfono o N.º…' },
  { key: 'id', label: 'N.º', placeholder: 'N.º de cotización, p. ej. 1780' },
  { key: 'name', label: 'Cliente', placeholder: 'Nombre del cliente' },
  { key: 'phone', label: 'Teléfono', placeholder: 'Celular, p. ej. 70000000' }
];
export const scopeOf = (scope) => (SEARCH_SCOPES.some((s) => s.key === scope) ? scope : 'all');

// Sin tildes ni mayúsculas: «jose» encuentra «José».
export const foldText = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
// Solo cifras, sin el 591 de Bolivia delante: «+591 700-00041» y «70000041» son lo mismo.
export const phoneDigits = (value) => {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length > 8 && digits.startsWith('591') ? digits.slice(3) : digits;
};
const idOf = (term) => {
  const match = String(term || '').trim().match(/^(?:#|n\.?\s?[º°o]\.?)?\s*(\d+)$/i);
  return match ? match[1] : '';
};
const explicitId = (term) => /^(?:#|n\.?\s?[º°o]\.?)\s*\d+$/i.test(String(term || '').trim());
const onlyPhoneChars = (term) => /^[\d\s()+-]+$/.test(String(term || '').trim());

export const matchesQuoteSearch = (quote, rawTerm, scope = 'all') => {
  const term = String(rawTerm || '').trim();
  if (!term) return true;
  const mode = scopeOf(scope);
  const id = String(quote?.id ?? '');
  const byId = () => { const wanted = idOf(term); return Boolean(wanted) && id === wanted; };
  const byName = () => foldText(quote?.customer_name).includes(foldText(term));
  const byPhone = () => {
    const digits = phoneDigits(term);
    return onlyPhoneChars(term) && Boolean(digits) && phoneDigits(quote?.customer_phone).includes(digits);
  };
  if (mode === 'id') return byId();
  if (mode === 'name') return byName();
  if (mode === 'phone') return byPhone();
  // Todo. «#1234» o «N.º 1234» piden una cotización concreta.
  if (explicitId(term)) return byId();
  return byName() || byPhone() || byId();
};

// En «Todo», la cotización cuyo N.º es exactamente lo escrito va primero.
export const rankQuoteSearch = (quotes, rawTerm, scope = 'all') => {
  const wanted = idOf(rawTerm);
  if (!wanted || scopeOf(scope) !== 'all') return quotes;
  const exact = quotes.filter((q) => String(q?.id ?? '') === wanted);
  return exact.length === 0 ? quotes : [...exact, ...quotes.filter((q) => String(q?.id ?? '') !== wanted)];
};

// Fecha de Bolivia (AAAA-MM-DD) de una cotización, para el filtro por fechas.
export const boliviaDay = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - 4 * 3600000).toISOString().slice(0, 10);
};
export const inDateRange = (quote, from = '', to = '') => {
  if (!from && !to) return true;
  const day = boliviaDay(quote?.created_at);
  if (!day) return false;
  return (!from || day >= from) && (!to || day <= to);
};

// Origen: hecha por el cliente en el sitio web o por el equipo.
export const ORIGIN_OPTIONS = [
  { key: '', label: 'Todos los orígenes' },
  { key: 'sitio', label: 'Sitio web' },
  { key: 'equipo', label: 'Hechas por el equipo' }
];
export const isSiteOrigin = (quote) => String(quote?.origen_detalle || '').startsWith('sitio web · ')
  || String(quote?.shipping_notes || '').startsWith('Cotización hecha por el cliente en el sitio web');
export const matchesOrigin = (quote, origin = '') => {
  if (origin === 'sitio') return isSiteOrigin(quote);
  if (origin === 'equipo') return !isSiteOrigin(quote);
  return true;
};

// Pedido del sitio que sigue en Cotizado, de las últimas 48 h: la misma regla
// que cuenta backend/lib/navSummary.js para la campana y el Inicio.
export const isWebPending = (quote, now = Date.now()) => quote?.status === 'Cotizado'
  && String(quote?.origen_detalle || '').startsWith('sitio web · ')
  && quote?.phone_status !== 'equivocado'
  && now - new Date(quote?.created_at ?? NaN).getTime() < 48 * 3600000;

const shortDay = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
// Etiquetas de los filtros en uso, cada una con la clave que la quita.
export const activeFilterChips = ({ search = '', scope = 'all', vendor = '', status = '', origin = '', from = '', to = '', warehouse = '', review = false, web = false } = {}) => {
  const chips = [];
  const term = String(search).trim();
  if (term) chips.push({ key: 'search', label: `${scopeOf(scope) === 'all' ? 'Buscar' : SEARCH_SCOPES.find((s) => s.key === scopeOf(scope)).label}: ${term}` });
  if (vendor) chips.push({ key: 'vendor', label: `Vendedor: ${vendor}` });
  if (status) chips.push({ key: 'status', label: `Estado: ${status}` });
  if (warehouse) chips.push({ key: 'warehouse', label: `Almacén: ${warehouse}` });
  if (origin) chips.push({ key: 'origin', label: `Origen: ${ORIGIN_OPTIONS.find((o) => o.key === origin)?.label || origin}` });
  if (from && to) chips.push({ key: 'dates', label: from === to ? `Fecha: ${shortDay(from)}` : `Fechas: ${shortDay(from)} a ${shortDay(to)}` });
  else if (from) chips.push({ key: 'dates', label: `Desde ${shortDay(from)}` });
  else if (to) chips.push({ key: 'dates', label: `Hasta ${shortDay(to)}` });
  if (web) chips.push({ key: 'web', label: 'Pedidos web sin cerrar (48 h)' });
  if (review) chips.push({ key: 'review', label: 'Para revisar' });
  return chips;
};
