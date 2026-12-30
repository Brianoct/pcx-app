// Lógica de la compra en el sitio público (inicio nuevo): medidas, colores,
// búsqueda, el pedido guardado en el navegador y el mensaje para WhatsApp.
// Sin React, para poder probarla sola.

export const LINES = [
  { key: 'acero', name: 'PCX Acero', short: 'Acero', tag: 'ACERO', use: 'Taller y garaje', photoAlt: 'Tablero PCX Acero con herramientas en un taller' },
  { key: 'armonia', name: 'PCX Armonía', short: 'Armonía', tag: 'ARMONÍA', use: 'Casa u oficina', photoAlt: 'Tablero PCX Armonía con útiles en casa' }
];
export const lineDef = (key) => LINES.find((line) => line.key === key) || null;
// "Acero — Taller y garaje": así se nombra la línea al elegirla.
export const lineLabel = (def) => (def ? `${def.short} — ${def.use}` : '');
// Lo que se muestra al elegir una línea: lo de esa línea y lo que el catálogo
// todavía no clasifica (no se adivina a cuál pertenece, así que no se esconde).
export const inLine = (item, line) => !line || !lineDef(item?.product_line) || item.product_line === line;
// Productos sin línea en el catálogo, para avisar a quien lo administra.
export const withoutLine = (items) => (items || []).filter((item) => !lineDef(item?.product_line));

// Con centavos van los dos dígitos: "Bs 43,20", no "Bs 43,2".
export const formatBs = (value) => {
  const n = Math.round(Number(value || 0) * 100) / 100;
  return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

// "Tablero 94x95 Negro", "94 × 95 cm", "94 X 95": ancho y alto en cm.
const SIZE_RE = /(\d{1,3})\s*[x×]\s*(\d{1,3})(?:\s*cm\b)?/i;
export const parseSize = (name) => {
  const match = String(name || '').match(SIZE_RE);
  return match ? { w: Number(match[1]), h: Number(match[2]) } : null;
};
export const sizeLabel = (size) => (size ? `${size.w} × ${size.h} cm` : '');

// El color es lo que sigue a la medida en el nombre: "Azul Petroleo".
export const colorOf = (name) => {
  const text = String(name || '');
  const match = text.match(SIZE_RE);
  if (!match) return '';
  return text.slice(match.index + match[0].length).replace(/\(.*?\)/g, '').trim();
};

const plain = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// "94 × 95 cm", "94x95" y "94 X 95" buscan lo mismo.
export const normalizeSearch = (text) => plain(text)
  .replace(/(\d)\s*[x×]\s*(\d)/g, '$1x$2')
  .replace(/(\d)\s*cm\b/g, '$1')
  .replace(/\s+/g, ' ')
  .trim();
export const matchesSearch = (item, query) => {
  const term = normalizeSearch(query);
  if (!term) return true;
  const haystack = normalizeSearch(`${item.name} ${item.sku} ${lineDef(item.product_line)?.use || ''} ${lineDef(item.product_line)?.name || ''}`);
  return term.split(' ').every((word) => haystack.includes(word));
};

export const isBoard = (item) => !item.is_combo && item.product_type === 'tablero';
export const isAccessory = (item) => !item.is_combo && item.product_type !== 'tablero' && item.product_type !== 'combo';

// Tableros de una línea agrupados por medida, del más grande al más chico.
// Dentro de cada medida, los colores; el primero es el más vendido o el negro
// o blanco de siempre.
export const groupBoards = (items, line) => {
  const groups = new Map();
  for (const item of items) {
    if (!isBoard(item) || !inLine(item, line)) continue;
    const size = parseSize(item.name);
    const key = size ? `${size.w}x${size.h}` : item.sku;
    if (!groups.has(key)) groups.set(key, { key, size, variants: [] });
    groups.get(key).variants.push({ ...item, color: colorOf(item.name) });
  }
  const rank = (variant) => (variant.best_seller_rank > 0 ? variant.best_seller_rank : 50)
    + (/negro|blanc/i.test(variant.color) ? 0 : 100);
  const list = [...groups.values()];
  list.forEach((group) => group.variants.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)));
  return list.sort((a, b) => ((b.size?.w || 0) * (b.size?.h || 0)) - ((a.size?.w || 0) * (a.size?.h || 0)));
};

// El tablero que se muestra en la primera pantalla de cada línea. Marketing
// puede fijarlo por código; si no, el más vendido o el más grande.
export const FEATURED_BOARD = { acero: 'T9495N', armonia: 'T4764B' };
export const FEATURED_EXTRA = { acero: 'G05C', armonia: 'B11BP' };
export const featuredBoard = (items, line, preferred = FEATURED_BOARD[line]) => {
  const boards = items.filter((item) => isBoard(item) && item.product_line === line);
  if (boards.length === 0) return null;
  const fixed = boards.find((item) => item.sku === String(preferred || '').toUpperCase());
  if (fixed) return fixed;
  const best = boards.filter((item) => item.best_seller_rank > 0).sort((a, b) => a.best_seller_rank - b.best_seller_rank)[0];
  return best || groupBoards(items, line)[0]?.variants[0] || boards[0];
};
// Accesorio que se sugiere junto a un tablero: el fijado o el más vendido de
// su línea.
export const featuredExtra = (items, line, preferred = FEATURED_EXTRA[line]) => {
  const extras = items.filter((item) => isAccessory(item) && item.product_line === line);
  if (extras.length === 0) return null;
  return extras.find((item) => item.sku === String(preferred || '').toUpperCase())
    || extras.filter((item) => item.best_seller_rank > 0).sort((a, b) => a.best_seller_rank - b.best_seller_rank)[0]
    || null;
};

// Nombre para mostrar: los tableros dicen su medida con unidad.
// Medidas de tablero que tiene una línea, como "94x95".
export const lineSizeKeys = (items, line) => [...new Set((items || [])
  .filter((item) => isBoard(item) && item.product_line === line)
  .map((item) => parseSize(item.name)).filter(Boolean).map((size) => `${size.w}x${size.h}`))];
// Una recomendación de tamaño ("1 tablero grande (94x95 cm)") vale para una
// línea si esa línea tiene alguna de las medidas que nombra. Sin medidas
// conocidas (catálogo sin cargar) no se descarta nada.
export const guideRowFits = (text, sizeKeys) => {
  if (!sizeKeys || sizeKeys.length === 0) return true;
  const named = [...String(text || '').matchAll(/(\d{1,3})\s*[x×]\s*(\d{1,3})/gi)].map((m) => `${Number(m[1])}x${Number(m[2])}`);
  return named.length === 0 || named.some((key) => sizeKeys.includes(key));
};

export const displayName = (item) => {
  if (!item) return '';
  if (isBoard(item)) {
    const size = parseSize(item.name);
    if (size) return `Tablero de ${sizeLabel(size)}`;
  }
  return String(item.name || '').replace(/\s*\(Combo\)\s*$/i, '');
};

// Contenido de un combo con nombres: [{ qty, name }].
export const comboContents = (combo, items) => (combo?.items || []).map((part) => {
  const product = items.find((item) => item.sku === String(part.sku || '').toUpperCase());
  return { qty: Number(part.quantity || 1), name: product ? product.name : String(part.sku || '') };
});

// ── Pedido guardado en el navegador ────────────────────────────────────────
// Sobrevive a recargar la página o ir a otra página y volver. Vence a los 7 días.
export const CART_KEY = 'pcx_pedido';
const CART_DAYS = 7;
// `line`, `board` y `noBoard`: la línea que se está mirando, el tablero elegido
// y si el pedido va sin tablero. `stash`: lo elegido en la otra línea.
export const emptyCart = () => ({ line: '', board: '', noBoard: false, stash: {}, qty: {}, invoice: '', city: '', place: '', delivery: '', name: '', phone: '', request: null, saved: null, ship: null });
// Ubicación del cliente con el costo de entrega local ya calculado por PCX.
const parseShip = (ship) => {
  if (!ship || typeof ship !== 'object') return null;
  const lat = Number(ship.lat); const lng = Number(ship.lng); const fee = Number(ship.fee); const km = Number(ship.km);
  if (![lat, lng, fee, km].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || fee < 0) return null;
  return { lat, lng, fee, km, city: String(ship.city || '').slice(0, 40) };
};
const parseQty = (raw) => {
  const qty = {};
  Object.entries(raw || {}).forEach(([sku, n]) => { if (Number(n) > 0) qty[String(sku).toUpperCase()] = Math.min(999, Math.floor(Number(n))); });
  return qty;
};
const parseBoard = (raw) => String(raw || '').toUpperCase().slice(0, 50);
const parseStash = (raw) => Object.fromEntries(LINES.map((def) => [def.key, raw?.[def.key]])
  .filter(([, part]) => part && typeof part === 'object')
  .map(([key, part]) => [key, { qty: parseQty(part.qty), board: parseBoard(part.board), noBoard: part.noBoard === true }]));
export const loadCart = (storage, now = Date.now()) => {
  try {
    const saved = JSON.parse(storage.getItem(CART_KEY) || 'null');
    if (!saved || now - Number(saved.at || 0) > CART_DAYS * 86400000) return emptyCart();
    return {
      line: lineDef(saved.line) ? saved.line : '',
      board: parseBoard(saved.board),
      noBoard: saved.noBoard === true,
      stash: parseStash(saved.stash),
      qty: parseQty(saved.qty),
      invoice: saved.invoice === 'cf' || saved.invoice === 'sf' ? saved.invoice : '',
      city: String(saved.city || '').slice(0, 40),
      place: String(saved.place || '').slice(0, 40),
      delivery: saved.delivery === 'recojo' || saved.delivery === 'entrega' ? saved.delivery : '',
      name: String(saved.name || '').slice(0, 120),
      phone: String(saved.phone || '').slice(0, 40),
      request: saved.request && typeof saved.request.key === 'string' && typeof saved.request.sig === 'string' ? { key: saved.request.key, sig: saved.request.sig } : null,
      saved: saved.saved && Number.isInteger(saved.saved.id) && typeof saved.saved.sig === 'string' ? { id: saved.saved.id, sig: saved.saved.sig, total: Number(saved.saved.total) || 0, percent: Number(saved.saved.percent) || 0, delivery: Number.isFinite(Number(saved.saved.delivery)) && saved.saved.delivery !== null ? Number(saved.saved.delivery) : null } : null,
      ship: parseShip(saved.ship)
    };
  } catch { return emptyCart(); }
};
export const saveCart = (storage, cart, now = Date.now()) => {
  try { storage.setItem(CART_KEY, JSON.stringify({ ...cart, at: now })); } catch { /* sin almacenamiento, el pedido vive en la página */ }
};

// Líneas del pedido con sus dos precios. Lo que ya no está en catálogo se cae.
export const cartLines = (cart, items) => Object.entries(cart.qty || {})
  .map(([sku, qty]) => {
    const item = items.find((it) => it.sku === sku);
    return item && qty > 0 ? { sku, qty, item, sf: Number(item.price || 0), cf: Number(item.price_cf || item.price || 0) } : null;
  })
  .filter(Boolean);
export const cartTotals = (lines) => ({
  units: lines.reduce((sum, line) => sum + line.qty, 0),
  sf: lines.reduce((sum, line) => sum + line.qty * line.sf, 0),
  cf: lines.reduce((sum, line) => sum + line.qty * line.cf, 0)
});
// La línea del pedido: la de su primer producto con línea. Un pedido no
// mezcla Acero con Armonía.
export const cartLine = (lines) => lines.map((line) => line.item.product_line).find(Boolean) || '';

// ── Entrega ────────────────────────────────────────────────────────────────
export const CITIES = ['La Paz', 'El Alto', 'Cochabamba', 'Santa Cruz', 'Oruro', 'Potosí', 'Sucre', 'Tarija', 'Trinidad', 'Cobija', 'Otra ciudad'];
export const STORE_CITIES = ['Cochabamba', 'Santa Cruz'];
export const OTHER_CITY = 'Otra ciudad';
// Cómo recibe el pedido: 'recojo' (solo donde hay tienda) o 'entrega'. Una
// ciudad sin tienda siempre es envío, aunque el pedido guardado no lo diga.
export const deliveryMode = ({ city = '', delivery = '' } = {}) => {
  if (delivery === 'recojo') return 'recojo';
  if (delivery === 'entrega') return 'entrega';
  return city && !STORE_CITIES.includes(city) ? 'entrega' : '';
};
// Destino escrito por el cliente cuando su ciudad no está en la lista: sin
// espacios de más y solo si de verdad nombra un lugar (dos letras seguidas).
export const placeName = (place) => {
  const named = String(place || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return /\p{L}{2}/u.test(named) ? named : '';
};
// La entrega está completa cuando el asesor ya no tiene que preguntar cómo
// ni dónde: recojo en una tienda, o envío a una ciudad con nombre.
export const deliveryReady = ({ city = '', delivery = '', place = '' } = {}) => {
  const mode = deliveryMode({ city, delivery });
  if (mode === 'recojo') return STORE_CITIES.includes(city);
  if (mode !== 'entrega' || !city) return false;
  return city !== OTHER_CITY || Boolean(placeName(place));
};
export const deliveryText = ({ city, delivery, place = '' }) => {
  if (!city) return '';
  if (STORE_CITIES.includes(city)) {
    if (delivery === 'recojo') return `recojo en tienda en ${city}`;
    if (delivery === 'entrega') return `entrega en ${city}`;
    return `estoy en ${city}`;
  }
  if (city !== OTHER_CITY) return `envío a ${city}`;
  const named = placeName(place);
  return named ? `envío a ${named}` : 'envío a otra ciudad';
};
// Entrega local con costo calculado: vale solo mientras el pedido siga siendo
// una entrega en la misma ciudad para la que se calculó.
export const localShip = (cart = {}) => {
  const ship = cart.ship;
  if (!ship || deliveryMode(cart) !== 'entrega' || !STORE_CITIES.includes(cart.city) || ship.city !== cart.city) return null;
  return ship;
};
// Lo que se sabe del costo de la entrega elegida. Sin ubicación son rangos de
// referencia que no se suman y PCX confirma en el chat; con la ubicación del
// cliente, la entrega local tiene precio exacto y va en el total.
// `shipping`: los rangos escritos en Sitio web.
export const deliveryNote = (cart = {}, shipping = {}) => {
  const { city = '', delivery = '' } = cart;
  const mode = deliveryMode({ city, delivery });
  if (mode === 'recojo') return 'Recoges tu pedido en la tienda. Tu asesor te confirma cuándo estará listo.';
  const ship = localShip(cart);
  if (ship) return `Entrega local en ${city}: ${formatBs(ship.fee)} según tu ubicación (${ship.km} km). Ya está sumado al total.`;
  if (mode === 'entrega' && STORE_CITIES.includes(city)) return `Entrega local en ${city}: Bs ${shipping?.local || '30 a 65'}. No está sumado al total; tu asesor te confirma el costo.`;
  if (mode === 'entrega') return `Envío nacional: Bs ${shipping?.national || '40 a 60'} aprox. No está sumado al total; tu asesor te confirma el costo.`;
  return '';
};

// Subtotal de referencia según la factura elegida, con el descuento de
// campaña si lo hay. No incluye envío.
export const referenceSubtotal = (totals, invoice, percent = 0) => {
  const base = invoice === 'cf' ? totals.cf : totals.sf;
  return percent > 0 ? Math.round(base * (100 - percent)) / 100 : base;
};

// ── Cotización guardada en PCX ─────────────────────────────────────────────
// El cliente termina su cotización y la guarda en PCX (POST /api/site/quotes)
// antes de avisar por WhatsApp. Mientras no la guarde, el pedido vive solo en
// su navegador.
export const validName = (name) => /\p{L}{2}/u.test(String(name || '').trim());
const phoneDigits = (phone) => String(phone || '').replace(/\D/g, '');
export const validPhone = (phone) => {
  const digits = phoneDigits(phone);
  return digits.length >= 7 && digits.length <= 15 && !/[^\d+\s()-]/.test(String(phone || ''));
};
// Huella de lo que se cotiza: si cambia cualquier dato, la cotización
// guardada ya no corresponde y hay que guardarla de nuevo.
export const quoteSignature = (cart) => JSON.stringify([
  Object.entries(cart.qty || {}).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)),
  cart.invoice || '', deliveryMode(cart), cart.city || '', cart.city === OTHER_CITY ? placeName(cart.place) : '',
  String(cart.name || '').replace(/\s+/g, ' ').trim(), phoneDigits(cart.phone),
  // Solo se agrega cuando hay ubicación: una cotización guardada antes sigue valiendo.
  ...(localShip(cart) ? [`${localShip(cart).lat},${localShip(cart).lng}`] : [])
]);
// Clave del envío: la misma mientras el contenido no cambie, para que un
// reintento (sin señal, doble toque) no cree dos cotizaciones.
export const requestFor = (cart, makeKey) => {
  const sig = quoteSignature(cart);
  return cart.request && cart.request.sig === sig ? cart.request : { key: makeKey(), sig };
};
export const savedQuoteFor = (cart) => (cart.saved && cart.saved.sig === quoteSignature(cart) ? cart.saved : null);
// Lo que se manda a guardar: códigos y cantidades, nunca precios (los pone el servidor).
// Nota para ventas con lo que el cliente eligió o vio. Lo esencial (regalo,
// descuento) va completo; solo el texto opcional (título de la promo) se
// recorta, con «…», para no pasar el máximo que acepta el servidor.
export const NOTE_MAX = 600;
export const clientNote = (essentials = [], optional = '') => {
  const base = essentials.filter(Boolean).join('. ');
  const extra = String(optional || '').trim();
  if (!extra) return base;
  const room = NOTE_MAX - base.length - (base ? 2 : 0);
  if (room <= 1) return base;
  const tail = extra.length > room ? `${extra.slice(0, room - 1)}…` : extra;
  return base ? `${base}. ${tail}` : tail;
};

export const quotePayload = (cart, request, note = '') => ({
  request_key: request.key,
  customer_name: String(cart.name || '').replace(/\s+/g, ' ').trim(),
  customer_phone: String(cart.phone || '').trim(),
  venta_type: cart.invoice,
  delivery: deliveryMode(cart),
  city: cart.city,
  place: cart.city === OTHER_CITY ? placeName(cart.place) : '',
  items: Object.entries(cart.qty || {}).filter(([, n]) => n > 0).map(([sku, qty]) => ({ sku, qty })),
  replaces: cart.saved?.id || undefined,
  note: String(note || ''),
  // Solo la ubicación: el costo lo vuelve a calcular el servidor.
  gps: localShip(cart) ? { lat: localShip(cart).lat, lng: localShip(cart).lng } : undefined
});

// ── Mensaje para WhatsApp ──────────────────────────────────────────────────
// Lleva lo mismo que la cotización en pantalla: productos con cantidad,
// factura, entrega y subtotal referencial. Es un pedido de cotización, no una
// compra confirmada: cierra pidiendo que PCX confirme.
export const buildMessage = ({ intro, lines, invoice, city = '', place = '', delivery = '', promoNote = '', giftNote = '', percent = 0, promoName = '', allProducts = false, reference = 0, name = '', shipFee = null }) => {
  const priceOf = (line) => (invoice === 'cf' ? line.cf : line.sf);
  const total = lines.reduce((sum, line) => sum + line.qty * priceOf(line), 0);
  const line = lineDef(cartLine(lines));
  const where = deliveryText({ city, delivery, place });
  const mode = where ? deliveryMode({ city, delivery }) : '';
  const ships = mode === 'entrega';
  // Con la cotización ya guardada, el mensaje es un aviso con su número.
  const parts = reference
    ? [`Hola PCX, hice el pedido N.º ${reference} en la web.`, ...(String(name || '').trim() ? [`A nombre de: ${String(name).replace(/\s+/g, ' ').trim()}`] : [])]
    : [String(intro || 'Hola PCX, quiero cotizar este pedido:').trim()];
  parts.push(invoice === 'cf' ? 'Pedido CON factura' : 'Pedido SIN factura');
  if (line) parts.push(`Línea ${line.name}`);
  parts.push('');
  lines.forEach((entry) => {
    const code = entry.item.is_combo ? '' : ` (${entry.sku})`;
    parts.push(`• ${entry.qty} × ${String(entry.item.name).trim()}${code}: ${formatBs(entry.qty * priceOf(entry))}`);
  });
  parts.push('');
  if (where) parts.push(`Entrega: ${where}`);
  const hasFee = ships && shipFee !== null && shipFee !== undefined;
  const noShipping = ships && !hasFee ? ' (sin envío)' : '';
  const goods = percent > 0 ? Math.round(total * (100 - percent)) / 100 : total;
  if (percent > 0) {
    parts.push(`Subtotal: ${formatBs(total)}`);
    // `allProducts`: la oferta vale para todo, con o sin asesor.
    parts.push(allProducts ? `${promoName || 'Promoción'}: ${percent}% de descuento en todos los productos` : `${promoName || 'Promoción'}, pedido armado por mí en la web: ${percent}% de descuento`);
    parts.push(`Subtotal referencial: ${formatBs(Math.round(total * (100 - percent)) / 100)}${noShipping}`);
  } else {
    parts.push(`Subtotal referencial: ${formatBs(total)}${noShipping}`);
  }
  if (hasFee) parts.push(`Envío local según mi ubicación: ${formatBs(shipFee)}`, `Total con envío: ${formatBs(Math.round((goods + Number(shipFee)) * 100) / 100)}`);
  if (promoNote) parts.push(`Promo de la semana: ${promoNote}`);
  if (giftNote) parts.push(giftNote);
  parts.push('', hasFee ? '¿Me confirman disponibilidad y el total?'
    : ships ? '¿Me confirman disponibilidad, el costo de envío y el total?'
    : mode === 'recojo' ? '¿Me confirman disponibilidad, el total y cuándo puedo recoger?'
      : '¿Me confirman disponibilidad y el total?');
  return parts.join('\n');
};

// Quien pide ayuda dice qué estaba mirando, así el asesor no empieza de cero.
export const helpMessage = ({ product = null, lines = [], promoTitle = '' } = {}) => {
  const seen = product
    ? ` Estoy viendo: ${String(product.name).trim()}${product.is_combo ? '' : ` (${product.sku})`}.`
    : lines.length > 0
      ? ` Tengo en mi cotización: ${lines.map((line) => `${line.qty} × ${String(line.item.name).trim()}`).join(', ')}.`
      : '';
  const promo = promoTitle ? ` Vi la promo: ${promoTitle}.` : '';
  return `Hola PCX, necesito ayuda para elegir mi tablero.${seen}${promo}`;
};

// Promo de regalo: cuánto falta, medido en precio sin factura.
export const giftProgress = (gift, sfTotal) => {
  const options = gift ? (gift.gifts || []).filter((item) => item.remaining !== 0) : [];
  const min = Number(gift?.min_total || 0);
  if (!gift || options.length === 0 || min <= 0) return null;
  const missing = Math.max(0, min - sfTotal);
  return { min, missing, earned: missing === 0 && sfTotal > 0, percent: Math.min(100, Math.round((sfTotal / min) * 100)), options, choice: gift.mode === 'eleccion' && options.length > 1 };
};

// Calendario de promos: una casilla por semana de la campaña.
// · `board.index`: la semana vigente. Su casilla muestra las fechas propias de
//   la promo (`board.dates`) cuando no coinciden con la semana de lunes a
//   domingo: la oferta de Navidad vale del 20 al 23.
// · `board.ended` ({ index, dates, title }): oferta de campaña que ocupó una
//   casilla y ya terminó. Esa casilla queda como terminada, con las fechas y el
//   título de la oferta, aunque su semana siga corriendo.
export const weekState = (board, i) => {
  if (board?.ended && board.ended.index === i) return 'past';
  return i < board.index ? 'past' : i === board.index ? 'now' : 'next';
};

// Parte de calendario de la cartelera, según la semana de fiestas, la oferta
// de campaña vigente (ocupa su casilla, con sus fechas) o la que ya terminó.
// `pastOffers`: todas las ofertas ya terminadas; las que no son la `ended`
// conservan sus fechas y su título en su casilla (`board.past`).
export const boardCalendar = (holiday, { offer = null, endedOffer = null, pastOffers = [] } = {}) => {
  const weeks = holiday?.weeks || null;
  const slot = (tag) => (weeks && tag ? weeks.findIndex((week) => week.tag === tag) : -1);
  const live = offer ? slot(offer.weekTag) : -1;
  const done = !offer && endedOffer ? slot(endedOffer.weekTag) : -1;
  return {
    weeks,
    index: live >= 0 ? live : holiday?.index ?? 0,
    dates: offer?.calendarDates || '',
    ended: done >= 0 ? { index: done, dates: endedOffer.dates, title: endedOffer.title } : null,
    past: (pastOffers || []).map((o) => ({ index: slot(o.weekTag), dates: o.dates, title: o.title })).filter((o) => o.index >= 0)
  };
};

// Cartelera del inicio, o null si no hay nada que anunciar.
// · Oferta de campaña vigente: ocupa su casilla con su título y fechas.
// · Promo vigente (`title`: texto de Marketing o regalo): la de la semana.
// · Sin promo, en la semana cuya oferta ya terminó (`idle`): no anuncia nada
//   nuevo; solo da paso al calendario, donde la oferta figura terminada, y
//   avisa cuándo se anuncia la siguiente.
export const promoBoard = ({ holiday = null, offer = null, endedOffer = null, pastOffers = [], title = '', detail = '' } = {}) => {
  const calendar = boardCalendar(holiday, { offer, endedOffer, pastOffers });
  if (offer) {
    const first = offer.datesLabel.charAt(0).toUpperCase() + offer.datesLabel.slice(1);
    return { title: offer.title, detail: offer.detail || `${first}. Con o sin asesor, sin compra mínima.`, until: offer.until, ...calendar, offer: true };
  }
  if (title) return { title, detail, until: holiday?.week.until || '', ...calendar };
  if (holiday && calendar.ended && calendar.ended.index === holiday.index) {
    const next = holiday.weeks[holiday.index + 1] || null;
    return { title: '', detail: '', until: '', ...calendar, idle: true, teaser: next ? `La promo de ${next.tag} se anuncia el ${next.reveal}` : '' };
  }
  return null;
};

// Casillas del modal. Si la oferta terminó a mitad de su semana y hay otra
// promo vigente (regalo o texto de Marketing), esa va en una casilla «Ahora»
// propia, sin el nombre ni las fechas de la oferta terminada.
export const promoCalendar = (board, content = null) => {
  const rows = [];
  (board?.weeks || []).forEach((week, i) => {
    const state = weekState(board, i);
    const ended = board.ended && board.ended.index === i ? board.ended : null;
    // Oferta terminada en una casilla ya pasada: se recuerda qué fue.
    const prior = !ended && state === 'past' ? (board.past || []).find((o) => o.index === i) || null : null;
    rows.push({
      key: week.tag,
      tag: week.tag,
      state,
      dates: ended ? ended.dates : prior ? prior.dates : (state === 'now' && board.dates) || week.dates,
      reveal: week.reveal,
      written: ended ? ended.title : prior ? prior.title : String(content?.holidays?.weeks?.[i]?.title || '').trim()
    });
    if (ended && i === board.index && board.title) {
      rows.push({ key: 'ahora', tag: '', state: 'now', dates: board.until ? `Hasta el ${board.until}` : '', reveal: '', written: '' });
    }
  });
  return rows;
};

// ── Activación ─────────────────────────────────────────────────────────────
// La compra nueva es la que ven todos. ?compra=actual vuelve a la anterior y
// ?compra=nueva regresa a esta; la elección dura mientras la pestaña siga
// abierta. Para volver a la anterior para todos, poner NEW_SHOP_DEFAULT en false.
export const NEW_SHOP_DEFAULT = true;
export const newShopEnabled = (search = '', storage = null) => {
  const match = String(search || '').match(/(?:^|[?&])compra=(nueva|actual)\b/);
  try {
    if (match) storage?.setItem('pcx_compra', match[1]);
    const saved = match ? match[1] : storage?.getItem('pcx_compra');
    if (saved === 'nueva') return true;
    if (saved === 'actual') return false;
  } catch { /* sin almacenamiento vale el enlace */ if (match) return match[1] === 'nueva'; }
  return NEW_SHOP_DEFAULT;
};

// ── Datos estructurados (schema.org) ───────────────────────────────────────
// La misma lista de productos del catálogo, en el formato que leen los
// buscadores y los agentes de compra. Precio de lista sin factura.
export const SITE_URL = 'https://www.pcxind.com';
export const productsJsonLd = (items = [], imageOf = (url) => url) => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: 'Catálogo PCX',
  itemListElement: items.filter((item) => Number(item.price) > 0).map((item, index) => {
    const image = imageOf(item.image_url || '');
    return {
      '@type': 'ListItem',
      position: index + 1,
      item: {
        '@type': 'Product',
        name: String(item.name || '').trim(),
        sku: item.sku,
        brand: { '@type': 'Brand', name: 'PCX' },
        ...(image ? { image } : {}),
        offers: {
          '@type': 'Offer',
          price: Number(item.price),
          priceCurrency: 'BOB',
          url: `${SITE_URL}/?p=${encodeURIComponent(item.sku)}`,
          seller: { '@type': 'Organization', name: 'PCX' }
        }
      }
    };
  })
});
